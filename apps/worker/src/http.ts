import type { RelyingParty } from "@partant/core";
import type { z } from "zod";

// The __Host- prefix makes the browser insist on Secure, Path=/ and no Domain.
export const SESSION_COOKIE = "__Host-session";
export const CHALLENGE_COOKIE = "__Host-challenge";

export const APP_HOST = "partant.swisscat.workers.dev";
export const APP_ORIGIN = `https://${APP_HOST}`;

const MAX_BODY_LENGTH = 65_536;

/** Passkeys belong to the live address. `npm run dev` uses localhost, which never reaches production. */
export const relyingParty = (request: Request): RelyingParty => {
	const { hostname, origin } = new URL(request.url);
	return hostname === "localhost" ? { id: hostname, origin } : { id: APP_HOST, origin: APP_ORIGIN };
};

export const json = (body: unknown, status = 200, cookie?: string): Response => {
	const headers = new Headers({ "cache-control": "no-store" });
	if (cookie) {
		headers.set("set-cookie", cookie);
	}
	return Response.json(body, { status, headers });
};

/** For JSON that is already text. */
export const jsonText = (text: string): Response =>
	new Response(text, {
		headers: { "cache-control": "no-store", "content-type": "application/json" },
	});

/** Returns null when the body is too long or does not match. */
export async function readBody<T>(request: Request, schema: z.ZodType<T>): Promise<T | null> {
	if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_LENGTH) {
		return null;
	}
	const { data } = schema.safeParse(await request.json().catch(() => null));
	return data ?? null;
}

export const makeCookie = (name: string, value: string, maxAge: number): string =>
	`${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;

export function readCookie(request: Request, name: string): string | null {
	const pairs = (request.headers.get("cookie") ?? "").split(";").map((pair) => pair.trim());
	return pairs.find((pair) => pair.startsWith(`${name}=`))?.slice(name.length + 1) || null;
}

/** Per IP address, against guessing and flooding. */
export async function isRateLimited(request: Request, env: Cloudflare.Env): Promise<boolean> {
	const key = request.headers.get("cf-connecting-ip") ?? "unknown";
	const { success } = await env.AUTH_LIMIT.limit({ key });
	return !success;
}

export const badRequest = (): Response => json({ error: "bad_request" }, 400);
