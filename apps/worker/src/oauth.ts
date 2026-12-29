import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import type { User } from "@partant/core";
import { z } from "zod";
import { APP_ORIGIN, json, readBody } from "./http.ts";

/** The only places a connection can be sent to: Claude itself. */
const CLAUDE_CALLBACKS = new Set([
	"https://claude.ai/api/mcp/auth_callback",
	"https://claude.com/api/mcp/auth_callback",
]);

/** What /mcp knows about its caller. Stored encrypted with the token. */
export const connectionProps = z.object({ userId: z.string() });

export const SCOPE = "orders";

export const areClaudeCallbacks = (uris: unknown): boolean =>
	Array.isArray(uris) && uris.length > 0 && uris.every((uri: string) => CLAUDE_CALLBACKS.has(uri));

const consentBody = z.object({ query: z.string().max(4096) });

/**
 * The two calls of the /authorize page: describe Claude's request, then approve it. The caller is
 * logged in, and index.ts has checked that the call comes from our own page.
 */
export async function handleConsent(
	request: Request,
	pathname: string,
	user: User,
	oauth: OAuthHelpers,
): Promise<Response | null> {
	const isApproval = pathname === "/api/oauth/approve";
	if (request.method !== "POST" || (!isApproval && pathname !== "/api/oauth/details")) {
		return null;
	}
	const body = await readBody(request, consentBody);
	if (!body) {
		return json({ error: "bad_request" }, 400);
	}
	const url = new URL("/authorize", APP_ORIGIN);
	url.search = body.query;
	const authRequest = await oauth.parseAuthRequest(new Request(url)).catch(() => null);
	if (
		!authRequest ||
		!CLAUDE_CALLBACKS.has(authRequest.redirectUri) ||
		!authRequest.codeChallenge
	) {
		return json({ error: "connection_invalid" }, 400);
	}
	if (!isApproval) {
		return json({ user, redirectHost: new URL(authRequest.redirectUri).hostname });
	}
	// Replaces this person's earlier connection from the same client.
	const { redirectTo } = await oauth.completeAuthorization({
		request: authRequest,
		userId: user.id,
		metadata: null,
		scope: [SCOPE],
		props: { userId: user.id } satisfies z.infer<typeof connectionProps>,
	});
	return json({ redirectTo });
}
