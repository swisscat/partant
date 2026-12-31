import { hashToken } from "@partant/core";
import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { resetDatabase } from "./database.ts";

const origin = "https://partant.swisscat.workers.dev";
const ADMIN = "11111111-1111-4111-8111-111111111111";
let caller = 0;

beforeEach(async () => {
	await resetDatabase();
	// A new address per test, so the rate limit of one does not affect the next.
	caller += 1;
});

const post = (path: string, body: unknown = {}, headers: Record<string, string> = {}) =>
	exports.default.fetch(`${origin}${path}`, {
		method: "POST",
		headers: { origin, "cf-connecting-ip": `192.0.2.${caller}`, ...headers },
		body: JSON.stringify(body),
	});
const get = (path: string, cookie = "") =>
	exports.default.fetch(`${origin}${path}`, { headers: { cookie } });
const cookieOf = (response: Response) => response.headers.get("set-cookie")?.split(";")[0] ?? "";
const errorOf = async (response: Response) => {
	const { error } = await response.json<{ error?: string }>();
	return `${response.status} ${error}`;
};

const join = (token: string, name: string) => post("/api/join", { token, name });
const rejoin = (token: string, userId: string | null) => post("/api/join/again", { token, userId });
const accept = (token: string) => post("/api/invitations", { token });
const findMember = () =>
	env.DB.prepare("SELECT id FROM users WHERE is_admin = 0").first<string>("id");
const whoIs = async (response: Response) => {
	const { user } = await (await get("/api/me", cookieOf(response))).json<{ user: object }>();
	return user;
};

const saveInvitation = async (token: string, userId: string, name: string, expiresAt: number) =>
	env.DB.prepare("INSERT INTO invitations VALUES (?, ?, ?, 1, ?)")
		.bind(await hashToken(token), userId, name, expiresAt)
		.run();

/** The first admin, as created with the GitHub workflow. Returns their cookie and the group link. */
async function startGroup() {
	await saveInvitation("first", ADMIN, "Camille", Date.now() + 60_000);
	const response = await accept("first");
	const cookie = cookieOf(response);
	const group = await post("/api/group/link", {}, { cookie });
	const { link } = await group.json<{ link: string }>();
	return { cookie, link };
}

describe("the first admin", () => {
	it("is created by a personal link that works once", async () => {
		const { cookie } = await startGroup();
		expect(await (await get("/api/me", cookie)).json()).toEqual({
			user: { id: ADMIN, displayName: "Camille", isAdmin: true },
		});
		expect(await errorOf(await accept("first"))).toBe("403 invitation_invalid");
	});

	it("cannot use an expired link", async () => {
		await saveInvitation("late", ADMIN, "Camille", Date.now() - 1);
		expect(await errorOf(await accept("late"))).toBe("403 invitation_invalid");
		expect(await env.DB.prepare("SELECT count(*) AS n FROM users").first("n")).toBe(0);
	});
});

describe("the group link", () => {
	it("creates an ordinary account", async () => {
		const { link } = await startGroup();
		const response = await join(link, "  Léa  B. ");
		expect(response.status).toBe(200);
		expect(response.headers.get("set-cookie")).toMatch(/HttpOnly; Secure; SameSite=Lax/);
		expect(await whoIs(response)).toMatchObject({ displayName: "Léa B.", isAdmin: false });
	});

	it("lets a member come back by choosing their name", async () => {
		const { link } = await startGroup();
		await join(link, "Léa");
		const names = await post("/api/join/names", { token: link });
		const id = await findMember();
		expect(await names.json()).toEqual([{ id, displayName: "Léa" }]);
		expect(await whoIs(await rejoin(link, id))).toEqual({ id, displayName: "Léa", isAdmin: false });
	});

	it("never gives an admin's account", async () => {
		const { link } = await startGroup();
		const response = await rejoin(link, ADMIN);
		expect(await errorOf(response)).toBe("403 member_unknown");
		expect(response.headers.get("set-cookie")).toBeNull();
	});

	it("gives nothing once replaced", async () => {
		const { link, cookie } = await startGroup();
		await join(link, "Léa");
		await post("/api/group/link", {}, { cookie });
		expect(await errorOf(await post("/api/join/names", { token: link }))).toBe("403 link_invalid");
		expect(await errorOf(await rejoin(link, await findMember()))).toBe("403 link_invalid");
		expect(await errorOf(await join(link, "Marc"))).toBe("403 link_invalid");
	});

	it.each([
		["a wrong link", "wrong", "Léa", "403 link_invalid"],
		["a name already taken", null, "cAmille", "403 name_taken"],
		["an invalid name", null, "<b>", "403 name_invalid"],
		["no name", null, " ", "403 name_invalid"],
	])("refuses %s", async (_, token, name, error) => {
		const { link } = await startGroup();
		expect(await errorOf(await join(token ?? link, name))).toBe(error);
	});

	it("treats accents and capitals as the same name", async () => {
		const { link } = await startGroup();
		await join(link, "Élodie");
		expect(await errorOf(await join(link, "élodie"))).toBe("403 name_taken");
		expect(await errorOf(await join(link, "Elodie"))).toBe("403 name_taken");
	});

	it("does not work before it exists", async () => {
		expect(await errorOf(await join("", "Léa"))).toBe("400 bad_request");
		expect(await errorOf(await join("null", "Léa"))).toBe("403 link_invalid");
	});

	it("stops at 100 members", async () => {
		const { link } = await startGroup();
		await env.DB.batch(
			Array.from({ length: 99 }, (_, index) =>
				env.DB.prepare(
					"INSERT INTO users (id, display_name, created_at, is_admin, name_key) VALUES (?, ?, 0, 0, ?)",
				).bind(`id-${index}`, `n${index}`, `n${index}`),
			),
		);
		expect(await errorOf(await join(link, "Léa"))).toBe("403 group_full");
	});
});

describe("sessions", () => {
	it("ends the session", async () => {
		const { cookie } = await startGroup();
		await post("/api/logout", {}, { cookie });
		expect((await get("/api/me", cookie)).status).toBe(401);
	});

	it("refuses changes sent from another website", async () => {
		const { cookie } = await startGroup();
		const response = await post("/api/group/link", {}, { cookie, origin: "https://evil.example" });
		expect(await errorOf(response)).toBe("403 wrong_origin");
	});

	it("limits attempts", async () => {
		const statuses = await Promise.all(
			Array.from(
				{ length: 40 },
				async () => (await post("/api/join/names", { token: "guess" })).status,
			),
		);
		expect(statuses).toContain(429);
	});
});

describe("looking after the group", () => {
	it("is closed to everyone but admins", async () => {
		const { link } = await startGroup();
		const cookie = cookieOf(await join(link, "Léa"));
		expect((await get("/api/group", cookie)).status).toBe(403);
		for (const path of ["/api/group/link", "/api/group/recovery", "/api/group/remove"]) {
			expect((await post(path, { userId: ADMIN }, { cookie })).status).toBe(403);
			expect((await post(path, { userId: ADMIN })).status).toBe(401);
		}
	});

	it("gives an admin a personal link for another device", async () => {
		const { cookie } = await startGroup();
		const created = await post("/api/group/recovery", { userId: ADMIN }, { cookie });
		const { token } = await created.json<{ token: string }>();
		expect(await whoIs(await accept(token))).toMatchObject({ id: ADMIN, isAdmin: true });
		expect(await errorOf(await accept(token))).toBe("403 invitation_invalid");
	});

	it("keeps an ordinary account ordinary, even with a personal link", async () => {
		const { cookie, link } = await startGroup();
		await join(link, "Léa");
		const id = await findMember();
		const created = await post("/api/group/recovery", { userId: id }, { cookie });
		const { token } = await created.json<{ token: string }>();
		expect(await whoIs(await accept(token))).toEqual({ id, displayName: "Léa", isAdmin: false });
	});

	it("really deletes someone, and replaces the link they knew", async () => {
		const { cookie, link } = await startGroup();
		const session = cookieOf(await join(link, "Léa"));
		const lea = await env.DB.prepare("SELECT id FROM users WHERE is_admin = 0").first<string>("id");
		const response = await post("/api/group/remove", { userId: lea }, { cookie });
		const group = await response.json<{ link: string; members: Array<unknown> }>();
		expect(group.members).toHaveLength(1);
		expect(group.link).not.toBe(link);
		expect((await get("/api/me", session)).status).toBe(401);
		expect(await errorOf(await rejoin(link, lea))).toBe("403 link_invalid");
		expect(await errorOf(await join(link, "Léa"))).toBe("403 link_invalid");
	});

	it("never removes an admin", async () => {
		const { cookie } = await startGroup();
		const response = await post("/api/group/remove", { userId: ADMIN }, { cookie });
		expect(await errorOf(response)).toBe("403 member_unknown");
		expect((await get("/api/me", cookie)).status).toBe(200);
	});
});
