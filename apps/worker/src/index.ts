import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { AppError, checkDatabase, findSessionUser, findUser } from "@partant/core";
import { handleAuth } from "./auth.ts";
import { handleGroup } from "./group.ts";
import { handleOrders } from "./orders.ts";
import {
	APP_ORIGIN,
	isRateLimited,
	json,
	readCookie,
	relyingParty,
	SESSION_COOKIE,
} from "./http.ts";
import { handleMcp } from "./mcp.ts";
import { areClaudeCallbacks, connectionProps, handleConsent, SCOPE } from "./oauth.ts";

/** The OAuth library adds its helpers to the bindings before it calls handleApp. */
interface AppEnv extends Cloudflare.Env {
	OAUTH_PROVIDER: OAuthHelpers;
}

const REGISTER_PATH = "/oauth/register";
const CONNECTION_SECONDS = 90 * 24 * 60 * 60;

async function handle(request: Request, env: AppEnv): Promise<Response> {
	const { pathname } = new URL(request.url);

	// Public on purpose: health, and the login and joining calls.
	if (request.method === "GET" && pathname === "/api/health") {
		await checkDatabase(env.DB);
		return json({ ok: true });
	}
	// Refuses changes sent from another website, which would carry the session cookie.
	if (request.method !== "GET" && request.headers.get("origin") !== relyingParty(request).origin) {
		return json({ error: "wrong_origin" }, 403);
	}
	const authResponse = await handleAuth(request, pathname);
	if (authResponse) {
		return authResponse;
	}

	// Everything below needs a session.
	const token = readCookie(request, SESSION_COOKIE);
	const user = token ? await findSessionUser(env.DB, token) : null;
	if (!user) {
		return json({ error: "unauthorized" }, 401);
	}
	if (request.method === "GET" && pathname === "/api/me") {
		return json({ user });
	}
	return (
		(await handleOrders(request, pathname, user)) ??
		(await handleGroup(request, pathname, user)) ??
		(await handleConsent(request, pathname, user, env.OAUTH_PROVIDER)) ??
		json({ error: "not_found" }, 404)
	);
}

/** The app's own API. Its pages are static files from apps/web, served before this code runs. */
async function handleApp(request: Request, env: AppEnv): Promise<Response> {
	try {
		return await handle(request, env);
	} catch (error) {
		if (error instanceof AppError) {
			return json({ error: error.code }, 403);
		}
		throw error;
	}
}

/** Lets Claude connect to /mcp. Each person approves their own connection on /authorize. */
const provider = new OAuthProvider<AppEnv>({
	apiRoute: "/mcp",
	apiHandler: {
		async fetch(request, env, ctx) {
			const { userId } = connectionProps.parse(ctx.props);
			// They may have left the group since they connected Claude.
			const user = await findUser(env.DB, userId);
			return user ? handleMcp(request, env.DB, user) : json({ error: "unauthorized" }, 403);
		},
	},
	defaultHandler: { fetch: handleApp },
	authorizeEndpoint: "/authorize",
	tokenEndpoint: "/oauth/token",
	clientRegistrationEndpoint: REGISTER_PATH,
	// Ends after 90 days without use.
	refreshTokenTTL: CONNECTION_SECONDS,
	refreshTokenIdleTTL: CONNECTION_SECONDS,
	clientRegistrationTTL: undefined,
	scopesSupported: [SCOPE],
	requiredScopes: [SCOPE],
	resourceMetadata: { resource: `${APP_ORIGIN}/mcp`, resource_name: "Partant" },
	clientRegistrationCallback: ({ clientMetadata }) =>
		areClaudeCallbacks(clientMetadata["redirect_uris"])
			? undefined
			: { code: "invalid_redirect_uri", description: "Only Claude can connect" },
});

export default {
	async fetch(request, env, ctx) {
		if (new URL(request.url).pathname === REGISTER_PATH && (await isRateLimited(request, env))) {
			return json({ error: "too_many_requests" }, 429);
		}
		return provider.fetch(request, env, ctx);
	},
} satisfies ExportedHandler<AppEnv>;
