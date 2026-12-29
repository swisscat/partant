import type { PasskeyResponse } from "@partant/core";
import {
	CHALLENGE_SECONDS,
	endSession,
	finishLogin,
	finishRegistration,
	SESSION_SECONDS,
	startInvitation,
	startJoin,
	startLogin,
} from "@partant/core";
import { env } from "cloudflare:workers";
import { z } from "zod";
import {
	badRequest,
	CHALLENGE_COOKIE,
	isRateLimited,
	json,
	makeCookie,
	readBody,
	readCookie,
	relyingParty,
	SESSION_COOKIE,
} from "./http.ts";

/** Only the outline is checked here: the WebAuthn library rejects bad fields, whatever the type says. */
const credentialBody = z.object({
	credential: z.custom<PasskeyResponse>(
		(value) => z.object({ id: z.string(), response: z.looseObject({}) }).safeParse(value).success,
	),
});
const token = z.string().min(1).max(100);
const joinBody = z.object({ token, name: z.string().max(100) });
const invitationBody = z.object({ token });

const withChallenge = (options: { challenge: string }): Response =>
	json(options, 200, makeCookie(CHALLENGE_COOKIE, options.challenge, CHALLENGE_SECONDS));

const withSession = (session: string): Response =>
	json({ ok: true }, 200, makeCookie(SESSION_COOKIE, session, SESSION_SECONDS));

const ROUTES: Record<string, (request: Request) => Promise<Response>> = {
	"/api/logout": async (request) => {
		const session = readCookie(request, SESSION_COOKIE);
		if (session) {
			await endSession(env.DB, session);
		}
		return json({ ok: true }, 200, makeCookie(SESSION_COOKIE, "", 0));
	},
	"/api/login/options": async (request) =>
		withChallenge(await startLogin(env.DB, relyingParty(request))),
	"/api/login": async (request) => {
		const body = await readBody(request, credentialBody);
		const challenge = readCookie(request, CHALLENGE_COOKIE) ?? "";
		return body
			? withSession(await finishLogin(env.DB, relyingParty(request), challenge, body.credential))
			: badRequest();
	},
	"/api/join/options": async (request) => {
		const body = await readBody(request, joinBody);
		return body
			? withChallenge(await startJoin(env.DB, relyingParty(request), body.token, body.name))
			: badRequest();
	},
	"/api/invitations/options": async (request) => {
		const body = await readBody(request, invitationBody);
		return body
			? withChallenge(await startInvitation(env.DB, relyingParty(request), body.token))
			: badRequest();
	},
	"/api/register": async (request) => {
		const body = await readBody(request, credentialBody);
		const challenge = readCookie(request, CHALLENGE_COOKIE) ?? "";
		return body
			? withSession(
					await finishRegistration(env.DB, relyingParty(request), challenge, body.credential),
				)
			: badRequest();
	},
};

/** Login, joining and logout: the only calls open to everyone. Returns null for any other request. */
export async function handleAuth(request: Request, pathname: string): Promise<Response | null> {
	const route = request.method === "POST" ? ROUTES[pathname] : undefined;
	if (!route) {
		return null;
	}
	if (await isRateLimited(request, env)) {
		return json({ error: "too_many_requests" }, 429);
	}
	return route(request);
}
