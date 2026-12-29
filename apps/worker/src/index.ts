import { checkDatabase } from "@partant/core";

const json = (body: unknown, status = 200): Response =>
	Response.json(body, { status, headers: { "cache-control": "no-store" } });

/** The app's own API. Its pages are static files from apps/web, served before this code runs. */
export default {
	async fetch(request, env) {
		const { pathname } = new URL(request.url);
		// Public on purpose. Every other route is closed.
		if (request.method === "GET" && pathname === "/api/health") {
			await checkDatabase(env.DB);
			return json({ ok: true });
		}
		return json({ error: "unauthorized" }, 401);
	},
} satisfies ExportedHandler<Cloudflare.Env>;
