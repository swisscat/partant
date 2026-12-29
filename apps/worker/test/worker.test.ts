import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vite-plus/test";

const origin = "https://partant.swisscat.workers.dev";

describe("worker", () => {
	it("reports health", async () => {
		const response = await exports.default.fetch(`${origin}/api/health`);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ ok: true });
	});

	it.each(["/api/me", "/api/orders", "/mcp", "/anything"])("keeps %s closed", async (path) => {
		const response = await exports.default.fetch(`${origin}${path}`);
		expect(response.status).toBe(401);
	});

	it("keeps writing closed", async () => {
		const response = await exports.default.fetch(`${origin}/api/health`, { method: "POST" });
		expect(response.status).toBe(401);
	});
});
