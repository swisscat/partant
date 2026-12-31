import {
	acceptInvitation,
	endSession,
	getNames,
	join,
	rejoin,
	SESSION_SECONDS,
} from "@partant/core";
import { env } from "cloudflare:workers";
import { z } from "zod";
import {
	badRequest,
	isRateLimited,
	json,
	makeCookie,
	readBody,
	readCookie,
	SESSION_COOKIE,
} from "./http.ts";

const token = z.string().min(1).max(100);
const joinBody = z.object({ token, name: z.string().max(100) });
const rejoinBody = z.object({ token, userId: z.uuid() });
const linkBody = z.object({ token });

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
	"/api/join": async (request) => {
		const body = await readBody(request, joinBody);
		return body ? withSession(await join(env.DB, body.token, body.name)) : badRequest();
	},
	"/api/join/names": async (request) => {
		const body = await readBody(request, linkBody);
		return body ? json(await getNames(env.DB, body.token)) : badRequest();
	},
	"/api/join/again": async (request) => {
		const body = await readBody(request, rejoinBody);
		return body ? withSession(await rejoin(env.DB, body.token, body.userId)) : badRequest();
	},
	"/api/invitations": async (request) => {
		const body = await readBody(request, linkBody);
		return body ? withSession(await acceptInvitation(env.DB, body.token)) : badRequest();
	},
};

/** Joining, coming back and logout: the only calls open to everyone. Returns null for any other request. */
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
