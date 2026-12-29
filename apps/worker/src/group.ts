import type { User } from "@partant/core";
import { createRecovery, getGroup, removeMember, replaceLink } from "@partant/core";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { badRequest, json, readBody } from "./http.ts";

const memberBody = z.object({ userId: z.uuid() });

/** For admins only. Returns null for any other request. */
export async function handleGroup(
	request: Request,
	pathname: string,
	user: User,
): Promise<Response | null> {
	if (pathname !== "/api/group" && !pathname.startsWith("/api/group/")) {
		return null;
	}
	if (!user.isAdmin) {
		return json({ error: "forbidden" }, 403);
	}
	if (request.method === "GET" && pathname === "/api/group") {
		return json(await getGroup(env.DB));
	}
	if (request.method !== "POST") {
		return null;
	}
	if (pathname === "/api/group/link") {
		await replaceLink(env.DB);
		return json(await getGroup(env.DB));
	}
	if (pathname !== "/api/group/recovery" && pathname !== "/api/group/remove") {
		return null;
	}
	const body = await readBody(request, memberBody);
	if (!body) {
		return badRequest();
	}
	if (pathname === "/api/group/recovery") {
		return json({ token: await createRecovery(env.DB, body.userId) });
	}
	await removeMember(env.DB, body.userId);
	return json(await getGroup(env.DB));
}
