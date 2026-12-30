import { hashToken } from "@partant/core";
import { env, exports } from "cloudflare:workers";

export const origin = "https://partant.swisscat.workers.dev";

/** Creates a neighbour who is logged in, and returns their cookie. */
export async function createPerson(id: string, name: string): Promise<string> {
	await env.DB.batch([
		env.DB.prepare(
			"INSERT INTO users (id, display_name, created_at, is_admin, name_key) VALUES (?, ?, 0, 0, ?)",
		).bind(id, name, name.toLowerCase()),
		env.DB.prepare("INSERT INTO sessions VALUES (?, ?, ?)").bind(
			await hashToken(`session-${id}`),
			id,
			Date.now() + 60_000,
		),
	]);
	return `__Host-session=session-${id}`;
}

export const getJson = (path: string, cookie: string) =>
	exports.default.fetch(`${origin}${path}`, { headers: { cookie } });

export const postJson = (path: string, body: unknown, headers: Record<string, string> = {}) =>
	exports.default.fetch(`${origin}${path}`, {
		method: "POST",
		headers: { origin, "content-type": "application/json", ...headers },
		body: JSON.stringify(body),
	});
