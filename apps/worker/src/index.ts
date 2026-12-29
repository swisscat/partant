import { AuthError, checkDatabase, findSessionUser } from "@partant/core";
import { handleAuth } from "./auth.ts";
import { handleGroup } from "./group.ts";
import { json, readCookie, relyingParty, SESSION_COOKIE } from "./http.ts";

async function handle(request: Request, env: Cloudflare.Env): Promise<Response> {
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
	return (await handleGroup(request, pathname, user)) ?? json({ error: "not_found" }, 404);
}

/** The app's own API. Its pages are static files from apps/web, served before this code runs. */
export default {
	async fetch(request, env) {
		try {
			return await handle(request, env);
		} catch (error) {
			if (error instanceof AuthError) {
				return json({ error: error.code }, 403);
			}
			throw error;
		}
	},
} satisfies ExportedHandler<Cloudflare.Env>;
