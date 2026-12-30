import { hashToken } from "@partant/core";
import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import type { Ceremony } from "./authenticator.ts";
import { createDevice } from "./authenticator.ts";
import { resetDatabase } from "./database.ts";

type Device = Awaited<ReturnType<typeof createDevice>>;

const rpId = "partant.swisscat.workers.dev";
const origin = `https://${rpId}`;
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

async function register(
	path: string,
	body: object,
	device: Device,
	change: Partial<Ceremony> = {},
	before?: () => Promise<Response>,
) {
	const started = await post(path, body);
	if (!started.ok) {
		return started;
	}
	const { challenge } = await started.json<{ challenge: string }>();
	const credential = await device.register({ challenge, origin, rpId, ...change });
	await before?.();
	return post("/api/register", { credential }, { cookie: cookieOf(started) });
}

const join = (token: string, name: string, device: Device, change?: Partial<Ceremony>) =>
	register("/api/join/options", { token, name }, device, change);

async function logIn(device: Device, change: Partial<Ceremony> = {}) {
	const started = await post("/api/login/options");
	const { challenge } = await started.json<{ challenge: string }>();
	const credential = await device.logIn({ challenge, origin, rpId, ...change });
	return post("/api/login", { credential }, { cookie: cookieOf(started) });
}

const saveInvitation = async (token: string, userId: string, name: string, expiresAt: number) =>
	env.DB.prepare("INSERT INTO invitations VALUES (?, ?, ?, 1, ?)")
		.bind(await hashToken(token), userId, name, expiresAt)
		.run();

/** The first admin, as created with the GitHub workflow. Returns their cookie and the group link. */
async function startGroup() {
	await saveInvitation("first", ADMIN, "Camille", Date.now() + 60_000);
	const device = await createDevice();
	const response = await register("/api/invitations/options", { token: "first" }, device);
	const cookie = cookieOf(response);
	const group = await post("/api/group/link", {}, { cookie });
	const { link } = await group.json<{ link: string }>();
	return { cookie, link, device };
}

describe("the first admin", () => {
	it("is created by a personal link that works once", async () => {
		const { cookie, device } = await startGroup();
		expect(await (await get("/api/me", cookie)).json()).toEqual({
			user: { id: ADMIN, displayName: "Camille", isAdmin: true },
		});
		expect((await logIn(device)).status).toBe(200);
		const again = await register("/api/invitations/options", { token: "first" }, device);
		expect(await errorOf(again)).toBe("403 invitation_invalid");
	});

	it("cannot use an expired link", async () => {
		await saveInvitation("late", ADMIN, "Camille", Date.now() - 1);
		const response = await register(
			"/api/invitations/options",
			{ token: "late" },
			await createDevice(),
		);
		expect(await errorOf(response)).toBe("403 invitation_invalid");
	});
});

describe("joining with the group link", () => {
	it("creates an ordinary account, which can log in again", async () => {
		const { link } = await startGroup();
		const device = await createDevice();
		const response = await join(link, "  Léa  B. ", device);
		expect(response.status).toBe(200);
		expect(response.headers.get("set-cookie")).toMatch(/HttpOnly; Secure; SameSite=Lax/);
		for (const cookie of [cookieOf(response), cookieOf(await logIn(device))]) {
			const { user } = await (await get("/api/me", cookie)).json<{ user: object }>();
			expect(user).toMatchObject({ displayName: "Léa B.", isAdmin: false });
		}
	});

	it.each([
		["a wrong link", "wrong", "Léa", "403 link_invalid"],
		["a name already taken", null, "cAmille", "403 name_taken"],
		["an invalid name", null, "<b>", "403 name_invalid"],
		["no name", null, " ", "403 name_invalid"],
	])("refuses %s", async (_, token, name, error) => {
		const { link } = await startGroup();
		expect(await errorOf(await join(token ?? link, name, await createDevice()))).toBe(error);
	});

	it("treats accents and capitals as the same name", async () => {
		const { link } = await startGroup();
		await join(link, "Élodie", await createDevice());
		expect(await errorOf(await join(link, "élodie", await createDevice()))).toBe("403 name_taken");
		expect(await errorOf(await join(link, "Elodie", await createDevice()))).toBe("403 name_taken");
	});

	it("refuses everyone before a link exists", async () => {
		expect(await errorOf(await join("", "Léa", await createDevice()))).toBe("400 bad_request");
		expect(await errorOf(await join("null", "Léa", await createDevice()))).toBe("403 link_invalid");
	});

	it("refuses a link replaced while someone was joining", async () => {
		const { link, cookie } = await startGroup();
		const response = await register(
			"/api/join/options",
			{ token: link, name: "Léa" },
			await createDevice(),
			{},
			() => post("/api/group/link", {}, { cookie }),
		);
		expect(await errorOf(response)).toBe("403 link_invalid");
		expect(await env.DB.prepare("SELECT count(*) AS n FROM users").first("n")).toBe(1);
	});

	it("gives a name to only one of two people joining together", async () => {
		const { link } = await startGroup();
		const response = await register(
			"/api/join/options",
			{ token: link, name: "Léa" },
			await createDevice(),
			{},
			async () => join(link, "léa", await createDevice()),
		);
		expect(await errorOf(response)).toBe("403 name_taken");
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
		expect(await errorOf(await join(link, "Léa", await createDevice()))).toBe("403 group_full");
	});

	it.each<[string, Partial<Ceremony>]>([
		["another website", { origin: "https://evil.example" }],
		["another host name", { rpId: "evil.example" }],
		["another challenge", { challenge: "AAAA" }],
		["a phone that did not check who holds it", { userVerified: false }],
	])("refuses a passkey from %s", async (_, change) => {
		const { link, device } = await startGroup();
		expect(await errorOf(await join(link, "Léa", await createDevice(), change))).toBe(
			"403 passkey_rejected",
		);
		expect(await errorOf(await logIn(device, change))).toBe("403 passkey_rejected");
	});
});

describe("logging in and out", () => {
	it("refuses an unknown passkey, and a challenge used twice", async () => {
		const { device } = await startGroup();
		expect(await errorOf(await logIn(await createDevice()))).toBe("403 passkey_rejected");
		const started = await post("/api/login/options");
		const { challenge } = await started.json<{ challenge: string }>();
		const credential = await device.logIn({ challenge, origin, rpId });
		const send = () => post("/api/login", { credential }, { cookie: cookieOf(started) });
		expect((await send()).status).toBe(200);
		expect(await errorOf(await send())).toBe("403 passkey_rejected");
	});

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
			Array.from({ length: 40 }, async () => (await post("/api/login/options")).status),
		);
		expect(statuses).toContain(429);
	});
});

describe("looking after the group", () => {
	it("is closed to everyone but admins", async () => {
		const { link } = await startGroup();
		const cookie = cookieOf(await join(link, "Léa", await createDevice()));
		expect((await get("/api/group", cookie)).status).toBe(403);
		for (const path of ["/api/group/link", "/api/group/recovery", "/api/group/remove"]) {
			expect((await post(path, { userId: ADMIN }, { cookie })).status).toBe(403);
			expect((await post(path, { userId: ADMIN })).status).toBe(401);
		}
	});

	it("gives a lost account a new passkey, and keeps it an ordinary account", async () => {
		const { cookie, link } = await startGroup();
		await join(link, "Léa", await createDevice());
		const lea = await env.DB.prepare("SELECT id FROM users WHERE is_admin = 0").first<string>("id");
		const created = await post("/api/group/recovery", { userId: lea }, { cookie });
		const { token } = await created.json<{ token: string }>();
		const phone = await createDevice();
		const response = await register("/api/invitations/options", { token }, phone);
		const { user } = await (await get("/api/me", cookieOf(response))).json<{ user: object }>();
		expect(user).toEqual({ id: lea, displayName: "Léa", isAdmin: false });
	});

	it("really deletes someone, and replaces the link they knew", async () => {
		const { cookie, link } = await startGroup();
		const device = await createDevice();
		const session = cookieOf(await join(link, "Léa", device));
		const lea = await env.DB.prepare("SELECT id FROM users WHERE is_admin = 0").first<string>("id");
		const response = await post("/api/group/remove", { userId: lea }, { cookie });
		const group = await response.json<{ link: string; members: Array<unknown> }>();
		expect(group.members).toHaveLength(1);
		expect(group.link).not.toBe(link);
		expect((await get("/api/me", session)).status).toBe(401);
		expect(await errorOf(await logIn(device))).toBe("403 passkey_rejected");
		expect(await errorOf(await join(link, "Léa", device))).toBe("403 link_invalid");
	});

	it("never removes an admin", async () => {
		const { cookie } = await startGroup();
		const response = await post("/api/group/remove", { userId: ADMIN }, { cookie });
		expect(await errorOf(response)).toBe("403 member_unknown");
		expect((await get("/api/me", cookie)).status).toBe(200);
	});
});
