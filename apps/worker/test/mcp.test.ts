import type { Order, Shop } from "@partant/core";
import {
	decodeText,
	getOrder,
	getProducts,
	readFeedItem,
	removeMember,
	saveShop,
} from "@partant/core";
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { fromSwissTime } from "../src/mcp.ts";
import { createPerson, origin, postJson } from "./client.ts";
import { resetDatabase } from "./database.ts";

const callback = "https://claude.ai/api/mcp/auth_callback";
const verifier = "a".repeat(64);

const LEA = "00000001-0000-4000-8000-000000000000";
const CAMILLE = "00000002-0000-4000-8000-000000000000";
let cookie = "";

beforeEach(async () => {
	await resetDatabase();
	cookie = await createPerson(LEA, "Léa");
});

const register = (redirectUri: string) =>
	postJson("/oauth/register", {
		client_name: "Claude",
		redirect_uris: [redirectUri],
		token_endpoint_auth_method: "none",
	});

async function authorizeQuery(change: Record<string, string> = {}) {
	const { client_id: clientId } = await (await register(callback)).json<{ client_id: string }>();
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
	const query = new URLSearchParams({
		response_type: "code",
		client_id: clientId,
		redirect_uri: callback,
		state: "state-1",
		scope: "orders",
		code_challenge: new Uint8Array(digest).toBase64({ alphabet: "base64url", omitPadding: true }),
		code_challenge_method: "S256",
		resource: `${origin}/mcp`,
		...change,
	});
	return { clientId, query: `?${query}` };
}

async function connect(): Promise<string> {
	const { clientId, query } = await authorizeQuery();
	const details = await postJson("/api/oauth/details", { query }, { cookie });
	expect(await details.json()).toMatchObject({ redirectHost: "claude.ai" });
	const approval = await postJson("/api/oauth/approve", { query }, { cookie });
	const { redirectTo } = await approval.json<{ redirectTo: string }>();
	const target = new URL(redirectTo);
	expect(target.origin + target.pathname).toBe(callback);
	expect(target.searchParams.get("state")).toBe("state-1");
	const response = await exports.default.fetch(`${origin}/oauth/token`, {
		method: "POST",
		body: new URLSearchParams({
			grant_type: "authorization_code",
			code: target.searchParams.get("code") ?? "",
			client_id: clientId,
			redirect_uri: callback,
			code_verifier: verifier,
		}),
	});
	expect(response.status).toBe(200);
	const tokens = await response.json<{ access_token: string; refresh_token: string }>();
	expect(tokens.refresh_token).toBeTruthy();
	return tokens.access_token;
}

interface ToolResult {
	isError?: boolean;
	content: Array<{ text: string }>;
}

async function call<T>(token: string, method: string, params: unknown = {}): Promise<T> {
	const response = await postJson(
		"/mcp",
		{ jsonrpc: "2.0", id: 1, method, params },
		{
			authorization: `Bearer ${token}`,
			accept: "application/json, text/event-stream",
			"mcp-protocol-version": "2025-06-18",
		},
	);
	expect(response.status).toBe(200);
	const body = await response.text();
	const message = body.startsWith("{") ? body : (/^data: (.*)$/m.exec(body)?.[1] ?? "");
	const { result } = await new Response(message).json<{ result: T }>();
	return result;
}

const tool = (token: string, name: string, args: unknown) =>
	call<ToolResult>(token, "tools/call", { name, arguments: args });

describe("connecting Claude", () => {
	it("tells Claude where to log in", async () => {
		const response = await exports.default.fetch(`${origin}/mcp`);
		expect(response.status).toBe(401);
		expect(response.headers.get("www-authenticate")).toContain("resource_metadata");
		const metadata = await exports.default.fetch(
			`${origin}/.well-known/oauth-protected-resource/mcp`,
		);
		expect(await metadata.json()).toMatchObject({ resource: `${origin}/mcp` });
	});

	it("only lets Claude register", async () => {
		expect((await register(callback)).status).toBe(201);
		expect((await register("https://evil.example/callback")).status).toBe(400);
		expect((await register("http://localhost:1234/callback")).status).toBe(400);
	});

	it("needs someone logged in, on our own page", async () => {
		const { query } = await authorizeQuery();
		expect((await postJson("/api/oauth/approve", { query })).status).toBe(401);
		const headers = { cookie, origin: "https://evil.example" };
		expect((await postJson("/api/oauth/approve", { query }, headers)).status).toBe(403);
	});

	it.each([
		["another callback", { redirect_uri: "https://evil.example/callback" }],
		["an unknown client", { client_id: "nobody" }],
	])("refuses %s", async (_, change) => {
		const { query } = await authorizeQuery(change);
		expect((await postJson("/api/oauth/approve", { query }, { cookie })).status).toBe(400);
	});
});

/** As poivre.ch sends them, with the fields we ask for. */
const feed = [
	{
		id: 38_465,
		name: "Poivre noir Kampot",
		variation: "Conditionnement: sachet 50 g",
		sku: "PVNRKA20MG",
		permalink:
			"https://www.poivre.ch/shop/produit/kampot/?attribute_pa_conditionnement=sachet-50-g",
		is_in_stock: true,
		prices: { price: "685", currency_code: "CHF", currency_minor_unit: 2 },
		images: [
			{ thumbnail: "https://www.poivre.ch/wp-content/uploads/2021/12/noirkampot-405x330.jpg" },
		],
	},
	{
		id: 43_118,
		name: "Poivre &#38; Gentiane suisse, Anne-Sophie Pic",
		variation: "Conditionnement: bocal 70 g",
		sku: "",
		permalink: "https://www.poivre.ch/shop/produit/gentiane/",
		is_in_stock: false,
		prices: { price: "2990", currency_code: "CHF", currency_minor_unit: 2 },
		images: [{ thumbnail: "javascript:alert(1)" }],
	},
	{
		id: 22_772,
		name: "Sans prix",
		prices: { price: "0", currency_code: "CHF", currency_minor_unit: 2 },
	},
];

async function use<T>(token: string, name: string, args: unknown = {}) {
	const { isError = false, content } = await tool(token, name, args);
	const result = await new Response(content[0]?.text).json<T>();
	return { isError, result };
}

/** Stands in for the shop. Like the real one, it leaves the pictures out of a list when asked for a part of them. */
const answerWith = (...pages: Array<unknown>) => {
	const calls: Array<URL> = [];
	vi.stubGlobal("fetch", (url: URL) => {
		calls.push(url);
		const page = url.searchParams.get("type") === "variation" ? pages[0] : (pages[1] ?? []);
		const fields = url.searchParams.get("_fields")?.split(",") ?? [];
		const hide = (key: string, value: unknown) =>
			key === "images" && !fields.includes("images") ? undefined : value;
		return Promise.resolve(new Response(JSON.stringify(page, hide)));
	});
	return calls;
};

describe("ordering through Claude", () => {
	let token = "";
	let shop: Shop;
	let order = "";

	beforeEach(async () => {
		await createPerson(CAMILLE, "Camille");
		token = await connect();
		shop = await saveShop(env.DB, {
			name: "poivre.ch",
			link: "https://www.poivre.ch",
			shipping: 950,
			freeAbove: 10_000,
			icon: "🌶️",
			split: "spent",
			box: null,
		});
		const { result } = await use<{ id: string }>(token, "start_order", {
			title: "Épices",
			shop_id: shop.id,
			deadline: "2099-07-01T20:00",
			pickup: "Chez Léa",
			allow_below_minimum: true,
		});
		order = result.id;
	});
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("offers its tools, each with a description", async () => {
		const { tools } = await call<{ tools: Array<{ name: string; description: string }> }>(
			token,
			"tools/list",
		);
		expect(tools.map(({ name }) => name)).toEqual([
			"list_orders",
			"get_order",
			"get_shopping_list",
			"start_order",
			"change_my_basket",
			"set_my_box_share",
			"leave_order",
			"suggest_idea",
			"list_shops",
			"save_shop",
			"list_products",
			"save_products",
			"import_products",
		]);
		expect(tools.every(({ description }) => description.length > 20)).toBe(true);
	});

	it("starts an order at Swiss time, with the shop's usual shipping", async () => {
		const started = await getOrder(env.DB, LEA, order);
		expect(started).toMatchObject({ shipping: 950, freeAbove: 10_000, starter: { name: "Léa" } });
		expect(new Date(started.deadline).toISOString()).toBe("2099-07-01T18:00:00.000Z");
		expect(new Date(fromSwissTime("2027-01-15T20:00")).toISOString()).toBe(
			"2027-01-15T19:00:00.000Z",
		);
	});

	it("copies products from the shop's website", async () => {
		const calls = answerWith(feed);
		const { result } = await use(token, "import_products", { shop_id: shop.id, search: "poivre" });
		expect(result).toEqual({
			saved_count: 2,
			saved: [
				"Poivre noir Kampot, sachet 50 g",
				"Poivre & Gentiane suisse, Anne-Sophie Pic, bocal 70 g",
			],
			has_more_pages: false,
		});
		expect(calls.map(({ origin: from }) => from)).toEqual(Array(2).fill("https://www.poivre.ch"));
		expect(await getProducts(env.DB, shop.id)).toMatchObject([
			{ name: "Poivre & Gentiane suisse, Anne-Sophie Pic", image: null, isAvailable: false },
			{
				name: "Poivre noir Kampot",
				size: "sachet 50 g",
				price: 685,
				isAvailable: true,
				image: "https://www.poivre.ch/wp-content/uploads/2021/12/noirkampot-405x330.jpg",
			},
		]);
		const again = await use(token, "import_products", { shop_id: shop.id });
		expect(again).toMatchObject({ isError: true, result: { refused: /10 seconds/ } });
	});

	it("says what to do when the website has no feed", async () => {
		answerWith({ code: "rest_no_route" });
		const { isError, result } = await use(token, "import_products", { shop_id: shop.id });
		expect(isError).toBe(true);
		expect(result).toMatchObject({ refused: expect.stringContaining("save_products") });
	});

	it("saves products read elsewhere, then fills and changes a basket", async () => {
		await use(token, "save_products", {
			shop_id: shop.id,
			products: [
				{
					ref: "K50",
					name: "Kampot",
					size: "50 g",
					price: 6.85,
					image: "https://www.poivre.ch/a.jpg",
				},
			],
		});
		const { result: found } = await use<{ products: Array<{ id: string; chf: number }> }>(
			token,
			"list_products",
			{ shop_id: shop.id, search: "KAMPOT 50" },
		);
		expect(found.products).toMatchObject([{ chf: 6.85, image: "https://www.poivre.ch/a.jpg" }]);
		const add = [
			{ product_id: found.products[0]?.id, quantity: 2 },
			{ new_product: { name: "Curry", price: 9.5 } },
		];
		const { result } = await use<{ person_share_chf: number; people: Order["participants"] }>(
			token,
			"change_my_basket",
			{ order_id: order, add },
		);
		expect(result.person_share_chf).toBe(32.7);
		const saved = await getOrder(env.DB, LEA, order);
		const change = [{ line_id: saved.participants[0]?.lines[0]?.id, quantity: 0 }];
		await use(token, "change_my_basket", { order_id: order, change });
		const { result: list } = await use(token, "get_shopping_list", { order_id: order });
		expect(list).toMatchObject({ items: [{ name: "Curry", quantity: 1 }], total_chf: 19 });
		const via = await env.DB.prepare("SELECT updated_via FROM orders").first("updated_via");
		expect(via).toBe("claude");
	});

	it("cannot touch someone else's basket", async () => {
		const person = "00000009-0000-4000-8000-000000000000";
		await env.DB.batch([
			env.DB.prepare(
				"INSERT INTO participants (id, order_id, user_id, created_at) VALUES (?, ?, ?, 0)",
			).bind(person, order, CAMILLE),
			env.DB.prepare(
				`INSERT INTO lines (id, participant_id, name, size, price, quantity, created_at)
				 VALUES (?, ?, 'Thé', '', 900, 1, 0)`,
			).bind(person, person),
		]);
		const change = [{ line_id: person, quantity: 0 }];
		const { isError } = await use(token, "change_my_basket", { order_id: order, change });
		expect(isError).toBe(true);
	});

	it("shares a box, and leaves it", async () => {
		const farm = { name: "Ferme", website: null, shipping: 9, free_above: null };
		const { result: saved } = await use<{ id: string }>(token, "save_shop", {
			...farm,
			icon: "🍊",
			box: { kg: 20, price: 78 },
		});
		const { result: changed } = await use(token, "save_shop", {
			...farm,
			shop_id: saved.id,
			shipping: 8,
		});
		expect(changed).toMatchObject({ icon: "🍊", shipping_chf: 8, box: { kg: 20, chf: 78 } });
		const { result } = await use<{ id: string }>(token, "start_order", {
			title: "Oranges",
			shop_id: saved.id,
			deadline: "2099-01-01T20:00",
			pickup: "Chez Léa",
		});
		const share = { order_id: result.id, want_kg: 4, at_most_kg: 6 };
		const { result: joined } = await use(token, "set_my_box_share", share);
		expect(joined).toMatchObject({ box: { missing_kg: 14 }, person_is_in: true });
		expect((await use(token, "leave_order", { order_id: result.id })).result).toEqual({
			left: true,
		});
		expect((await getOrder(env.DB, LEA, result.id)).participants).toEqual([]);
	});

	it("stops working when the person leaves the group", async () => {
		await env.DB.prepare("UPDATE orders SET stage = 'cancelled'").run();
		await removeMember(env.DB, LEA);
		const response = await postJson(
			"/mcp",
			{ jsonrpc: "2.0", id: 1, method: "tools/list" },
			{ authorization: `Bearer ${token}`, accept: "application/json, text/event-stream" },
		);
		expect(response.status).toBe(403);
	});
});

it("reads the feed's text as plain text", () => {
	expect(decodeText("Mélange d&#8217;épices &amp; <b>sel</b>&nbsp;")).toBe(
		"Mélange d’épices & <b>sel</b>",
	);
	expect(readFeedItem({ name: "x", prices: { price: "1e9", currency_code: "EUR" } })).toBeNull();
});
