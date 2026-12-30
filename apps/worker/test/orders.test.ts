import type { Order, OrderChange, Shop, ShopValues } from "@partant/core";
import {
	AppError,
	changeIdeas,
	changeOrder,
	deleteOrder,
	fillBoxes,
	getOrder,
	getOrders,
	getChoicesJson,
	getProducts,
	missingAmount,
	removeMember,
	saveProducts,
	saveShop,
	saveTwint,
	shareCosts,
	shoppingList,
	startOrder,
	toCentimes,
	todosOf,
} from "@partant/core";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { createPerson, getJson, postJson } from "./client.ts";
import { resetDatabase } from "./database.ts";

const DAY = 86_400_000;
const names = ["Camille", "Léa", "Marc", "Nadia"];
const idOf = (name: string) => `0000000${names.indexOf(name)}-0000-4000-8000-000000000000`;
const as = (name: string) =>
	({ user: { id: idOf(name), displayName: name, isAdmin: false }, via: "app" }) as const;

const SHOP: ShopValues = {
	name: "L’Épicerie",
	link: "https://epicerie.example",
	shipping: 950,
	freeAbove: 10_000,
	icon: null,
	split: "spent",
	box: null,
};
const TWINT = "079 555 01 23";
let shop: Shop;
let cookies: Record<string, string> = {};

beforeEach(async () => {
	await resetDatabase();
	cookies = {};
	for (const name of names) {
		cookies[name] = await createPerson(idOf(name), name);
	}
	shop = await saveShop(env.DB, SHOP);
	await Promise.all(names.map((name) => saveTwint(env.DB, idOf(name), TWINT)));
});

const refusal = (work: Promise<unknown>) =>
	work.then(
		() => "accepted",
		(error: unknown) => (error instanceof AppError ? error.code : String(error)),
	);

/** Allows less than the minimum, unless told otherwise. */
const start = async (name: string, box: Shop["box"] = null, allowsBelow = true) => {
	await saveShop(env.DB, { ...SHOP, box, shipping: box ? 900 : 950 }, shop.id);
	return startOrder(env.DB, as(name), {
		title: "Test",
		shopId: shop.id,
		deadline: Date.now() + DAY,
		pickup: "Chez moi",
		allowsBelow,
	});
};

const change = (name: string, order: Order, what: OrderChange) =>
	changeOrder(env.DB, as(name), order.id, what);

const add = (
	name: string,
	order: Order,
	product: string,
	price: number,
	quantity = 1,
	guest?: string,
) =>
	change(name, order, {
		type: "add",
		items: [{ item: { product: { name: product, price } }, quantity }],
		guest,
	});

const owedBy = (order: Order) => {
	const { owed } = shareCosts(order);
	return Object.fromEntries(order.participants.map(({ id, name }) => [name, owed.get(id)]));
};
const passDeadline = () => env.DB.prepare("UPDATE orders SET deadline = 1").run();

describe("a shared box", () => {
	it("goes from joining to finished", async () => {
		let order = await start("Léa", { kg: 20, price: 7800 });
		await change("Léa", order, { type: "want", min: 4, max: 6 });
		await change("Marc", order, { type: "want", min: 5, max: 5 });
		order = await change("Nadia", order, { type: "want", min: 3, max: 4 });
		expect(fillBoxes(order)).toMatchObject({ min: 12, max: 15, isFull: false, missing: 5 });
		expect(await refusal(change("Léa", order, { type: "close", version: order.version }))).toBe(
			"not_full",
		);
		order = await change("Camille", order, { type: "want", min: 4, max: 6 });
		expect(fillBoxes(order).isFull).toBe(true);

		order = await change("Léa", order, { type: "close", version: order.version });
		expect(order.participants.map(({ name, kg }) => [name, kg])).toEqual([
			["Léa", 6],
			["Marc", 5],
			["Nadia", 4],
			["Camille", 5],
		]);
		expect(await refusal(change("Marc", order, { type: "want", min: 9, max: 9 }))).toBe(
			"order_closed",
		);
		await change("Léa", order, { type: "prices", lines: [], boxPrice: 8000, shipping: 900 });
		order = await change("Léa", order, { type: "ask" });
		expect(owedBy(order)).toEqual({ Léa: 2670, Marc: 2225, Nadia: 1780, Camille: 2225 });
		expect(todosOf(order, idOf("Camille"), Date.now())).toEqual([{ type: "pay", amount: 2225 }]);

		order = await change("Léa", order, { type: "ready" });
		expect(await refusal(change("Léa", order, { type: "finish" }))).toBe("not_settled");
		order = await change("Camille", order, { type: "paid" });
		expect(todosOf(order, idOf("Léa"), Date.now())).toContainEqual({ type: "confirm", count: 1 });
		for (const { id, name } of order.participants) {
			if (name !== "Léa") {
				await change("Léa", order, { type: "confirm", participantId: id, payment: "confirmed" });
			}
			await change("Léa", order, { type: "collected", participantId: id, isCollected: true });
		}
		order = await change("Léa", order, { type: "finish" });
		expect(order.stage).toBe("done");
		expect(todosOf(order, idOf("Léa"), Date.now())).toEqual([]);
	});

	it("fills several boxes, and says what is missing or too much", async () => {
		const order = await start("Léa", { kg: 20, price: 7800 });
		await change("Léa", order, { type: "want", min: 23, max: 26 });
		const more = await getOrder(env.DB, idOf("Léa"), order.id);
		expect(fillBoxes(more)).toMatchObject({ goal: 40, isFull: false, missing: 14, extra: 3 });
		const full = await change("Marc", order, { type: "want", min: 1, max: 30 });
		expect([...fillBoxes(full).kg.values()].reduce((a, b) => a + b)).toBe(40);
	});
});

describe("a free basket", () => {
	it("has free shipping only above the limit", async () => {
		const order = await start("Camille");
		let latest = await add("Léa", order, "Kampot", 10_000);
		expect(shareCosts(latest)).toMatchObject({ goods: 10_000, shipping: 950, total: 10_950 });
		latest = await add("Marc", order, "Curry", 5);
		expect(shareCosts(latest)).toMatchObject({ goods: 10_005, shipping: 0 });
	});

	it("is not ordered below the minimum, and shows no shipping, unless the starter allows it", async () => {
		const order = await start("Camille", null, false);
		let latest = await add("Léa", order, "Kampot", 10_000);
		expect(shareCosts(latest)).toMatchObject({ shipping: 0, total: 10_000 });
		expect(missingAmount(latest)).toBe(5);
		const close = (version: number) => change("Camille", order, { type: "close", version });
		expect(await refusal(close(latest.version))).toBe("below_minimum");
		const { title, deadline, pickup } = latest;
		const edit = { type: "edit", title, deadline, pickup } as const;
		latest = await change("Camille", order, { ...edit, allowsBelow: true });
		expect(missingAmount(latest)).toBe(0);
		expect(shareCosts(latest)).toMatchObject({ shipping: 950, total: 10_950 });
		// Changing something else keeps the choice.
		latest = await change("Camille", order, edit);
		expect((await close(latest.version)).stage).toBe("ordered");
	});

	it("splits shipping, rounds to 5 centimes, and always adds up to the total", async () => {
		const order = await start("Camille");
		await add("Camille", order, "A", 333);
		await add("Léa", order, "B", 1001);
		const latest = await add("Marc", order, "C", 777, 3);
		const owed = owedBy(latest);
		expect(owed["Léa"]).toBe(1260);
		expect((owed["Marc"] ?? 1) % 5).toBe(0);
		expect(Object.values(owed).reduce((sum = 0, amount = 0) => sum + amount, 0)).toBe(
			shareCosts(latest).total,
		);
		const equal = shareCosts({ ...latest, split: "equal" });
		expect([...equal.owed.values()].reduce((a, b) => a + b)).toBe(equal.total);
	});

	it("counts the same product once in the shopping list", async () => {
		const order = await start("Camille");
		await add("Léa", order, "Kampot", 685);
		await add("Léa", order, "Kampot", 685);
		const latest = await add("Marc", order, "Kampot", 685, 2);
		expect(latest.participants[0]?.lines).toHaveLength(1);
		expect(shoppingList(latest)).toMatchObject([{ name: "Kampot", quantity: 4 }]);
	});

	it("uses the prices really paid, and remembers them for next time", async () => {
		const order = await start("Camille");
		await add("Léa", order, "Kampot", 685);
		let latest = await add("Marc", order, "Curry", 500);
		const lines = latest.participants.flatMap((person) => person.lines);
		await change("Camille", latest, { type: "close", version: latest.version });
		await change("Camille", latest, {
			type: "prices",
			lines: [
				{ id: lines[0]?.id ?? "", price: 700, isMissing: false },
				{ id: lines[1]?.id ?? "", price: 500, isMissing: true },
			],
			shipping: 0,
		});
		latest = await change("Camille", latest, { type: "ask" });
		expect(owedBy(latest)).toEqual({ Léa: 700, Marc: undefined });
		const products = await getProducts(env.DB, shop.id);
		expect(products.map(({ name, price, isKnown }) => [name, price, isKnown])).toEqual([
			["Curry", 500, true],
			["Kampot", 700, true],
		]);
		expect(await refusal(change("Marc", latest, { type: "paid" }))).toBe("accepted");
	});

	it("only takes products of its own shop", async () => {
		const other = await saveShop(env.DB, {
			...SHOP,
			name: "Ferme",
		});
		const [productId = ""] = await saveProducts(env.DB, other.id, [{ name: "Œufs", price: 600 }]);
		const order = await start("Camille");
		const items = [{ item: { productId }, quantity: 1 }];
		expect(await refusal(change("Léa", order, { type: "add", items }))).toBe("product_unknown");
	});

	it("takes a guest's order, and someone out when their basket is empty", async () => {
		const order = await start("Camille");
		let latest = await add("Léa", order, "Thé", 900, 1, "Mme Rey");
		expect(latest.participants).toMatchObject([{ name: "Mme Rey", isGuest: true }]);
		const line = latest.participants[0]?.lines[0]?.id ?? "";
		const lines = [{ id: line, quantity: 0 }];
		expect(await refusal(change("Marc", order, { type: "quantity", lines }))).toBe("not_yours");
		latest = await change("Léa", order, { type: "quantity", lines });
		expect(latest.participants).toEqual([]);
	});
});

describe("who can do what", () => {
	it("keeps the starter's decisions to the starter", async () => {
		const order = await start("Camille");
		const latest = await add("Léa", order, "Thé", 900);
		const person = latest.participants[0]?.id ?? "";
		const changes: Array<OrderChange> = [
			{ type: "close", version: latest.version },
			{ type: "cancel" },
			{ type: "ask" },
			{ type: "ready" },
			{ type: "finish" },
			{ type: "prices", lines: [], shipping: 0 },
			{ type: "confirm", participantId: person, payment: "confirmed" },
			{ type: "edit", title: "x", deadline: Date.now() + DAY, pickup: "x" },
		];
		for (const what of changes) {
			expect(await refusal(change("Léa", latest, what))).toBe("not_starter");
		}
		expect(await refusal(change("Marc", latest, { type: "remove", participantId: person }))).toBe(
			"not_yours",
		);
		expect(await refusal(deleteOrder(env.DB, as("Léa"), order.id))).toBe("not_starter");
	});

	it("shows the TWINT number only to the people in the order, once they have to pay", async () => {
		const order = await start("Camille");
		expect((await add("Léa", order, "Thé", 900)).twint).toBeNull();
		const { version, twint } = await getOrder(env.DB, idOf("Camille"), order.id);
		expect(twint).toBe(TWINT);
		await change("Camille", order, { type: "close", version });
		await saveTwint(env.DB, idOf("Camille"), "");
		expect(await refusal(change("Camille", order, { type: "ask" }))).toBe("twint_missing");
		await saveTwint(env.DB, idOf("Camille"), TWINT);
		await change("Camille", order, { type: "ask" });
		expect((await getOrder(env.DB, idOf("Léa"), order.id)).twint).toBe(TWINT);
		expect((await getOrder(env.DB, idOf("Marc"), order.id)).twint).toBeNull();
	});

	it("refuses changes after the deadline, but lets the starter place the order", async () => {
		const order = await start("Camille");
		await add("Léa", order, "Thé", 900);
		await passDeadline();
		expect(await refusal(add("Marc", order, "Thé", 900))).toBe("order_closed");
		const latest = await getOrder(env.DB, idOf("Camille"), order.id);
		expect(todosOf(latest, idOf("Camille"), Date.now())).toEqual([{ type: "close" }]);
		const closed = await change("Camille", latest, { type: "close", version: latest.version });
		expect(closed.stage).toBe("ordered");
	});

	it("does not place an order that changed since the starter saw it", async () => {
		const order = await start("Camille");
		const seen = await add("Léa", order, "Thé", 900);
		await add("Marc", order, "Curry", 500);
		expect(await refusal(change("Camille", seen, { type: "close", version: seen.version }))).toBe(
			"order_changed",
		);
	});

	it("keeps everyone's items when they join at the same moment", async () => {
		const order = await start("Camille");
		await Promise.all(["Léa", "Marc", "Nadia"].map((name) => add(name, order, name, 100)));
		const latest = await getOrder(env.DB, idOf("Camille"), order.id);
		expect(latest.participants).toHaveLength(3);
		expect(latest.version).toBe(4);
	});
});

describe("leaving no trace", () => {
	it("really deletes a cancelled order", async () => {
		const order = await start("Camille");
		await add("Léa", order, "Thé", 900);
		expect(await refusal(deleteOrder(env.DB, as("Camille"), order.id))).toBe("not_now");
		await change("Camille", order, { type: "cancel" });
		await deleteOrder(env.DB, as("Camille"), order.id);
		for (const table of ["orders", "participants", "lines"]) {
			expect(await env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first("n")).toBe(0);
		}
	});

	it("removes someone's name from past orders, but not during a current one", async () => {
		const order = await start("Camille");
		await add("Léa", order, "Thé", 900);
		await changeIdeas(env.DB, as("Léa"), { type: "add", text: "Miel" });
		expect(await refusal(removeMember(env.DB, idOf("Léa")))).toBe("member_busy");
		expect(await refusal(removeMember(env.DB, idOf("Camille")))).toBe("member_busy");
		await change("Camille", order, { type: "cancel" });
		await removeMember(env.DB, idOf("Léa"));
		await removeMember(env.DB, idOf("Camille"));
		const [past] = await getOrders(env.DB, idOf("Marc"));
		expect(past?.starter).toEqual({ id: null, name: "Ancien membre" });
		expect(past?.participants[0]).toMatchObject({ name: "Ancien membre", userId: null });
	});
});

describe("shops", () => {
	it("updates a product saved twice, and keeps its picture", async () => {
		const image = "https://epicerie.example/a.jpg";
		await saveProducts(env.DB, shop.id, [{ name: "Kampot", size: "50 g", price: 685, image }]);
		await saveProducts(env.DB, shop.id, [
			{ name: "kampot", size: "50 G", price: 700 },
			{ name: "Kampot", size: "150 g", price: 1865, isAvailable: false },
		]);
		const products = await getProducts(env.DB, shop.id);
		expect(products).toHaveLength(2);
		expect(products.find(({ price }) => price === 700)).toMatchObject({ image, isAvailable: true });
	});

	it("offers only what is available, from A to Z", async () => {
		expect(await getChoicesJson(env.DB, shop.id)).toBe("[]");
		await saveProducts(env.DB, shop.id, [
			{ name: "Kampot", size: "50 g", price: 685 },
			{ name: "Épuisé", price: 700, isAvailable: false },
			{ name: 'Curry "doux"', price: 500 },
		]);
		const choices: unknown = JSON.parse(await getChoicesJson(env.DB, shop.id));
		const common = { id: expect.any(String), image: null, isKnown: false };
		expect(choices).toEqual([
			{ ...common, name: 'Curry "doux"', size: "", price: 500 },
			{ ...common, name: "Kampot", size: "50 g", price: 685 },
		]);
	});

	it("offers a whole catalogue at once", async () => {
		const products = Array.from({ length: 100 }, (_, index) => ({ name: `P${index}`, price: 100 }));
		for (let page = 0; page < 12; page += 1) {
			await saveProducts(
				env.DB,
				shop.id,
				products.map((product) => ({ ...product, size: `${page}` })),
			);
		}
		const choices: unknown = JSON.parse(await getChoicesJson(env.DB, shop.id));
		expect(choices).toHaveLength(1200);
	});

	it("does not have two shops with the same name", async () => {
		const same = { ...SHOP, name: "l’epicerie" };
		expect(await refusal(saveShop(env.DB, same))).toBe("shop_taken");
		expect(await refusal(saveShop(env.DB, same, shop.id))).toBe("accepted");
	});
});

const body = () => ({
	title: "Épices",
	shopId: shop.id,
	deadline: Date.now() + DAY,
	pickup: "Chez moi",
	shipping: 950,
	freeAbove: 10_000,
	split: "spent",
});

const readHome = async () =>
	(await getJson("/api/home", cookies["Camille"] ?? "")).json<{
		backupAt: number | null;
		twint: string | null;
	}>();

describe("the app's calls", () => {
	it("starts, changes and shows an order", async () => {
		const cookie = cookies["Camille"] ?? "";
		const order = await (await postJson("/api/orders", body(), { cookie })).json<Order>();
		const items = [{ item: { product: { name: "Thé", price: 900 } }, quantity: 2 }];
		const changed = await postJson(
			"/api/orders/change",
			{ id: order.id, change: { type: "add", items } },
			{ cookie },
		);
		expect(changed.status).toBe(200);
		const home = await (
			await getJson("/api/home", cookies["Léa"] ?? "")
		).json<{
			orders: Array<Order>;
			shops: Array<Shop>;
		}>();
		expect(home.orders[0]?.participants[0]?.lines[0]).toMatchObject({ name: "Thé", quantity: 2 });
		expect(home.shops[0]?.products).toBe(1);
	});

	it("tells only admins when the backup last worked", async () => {
		expect((await readHome()).backupAt).toBeNull();
		await env.DB.prepare("UPDATE users SET is_admin = 1").run();
		expect((await readHome()).backupAt).toBeGreaterThan(Date.now() - 60_000);
	});

	it("saves one's own TWINT number", async () => {
		const cookie = cookies["Camille"] ?? "";
		const save = (twint: string) => postJson("/api/twint", { twint }, { cookie });
		expect((await save("079 555 00 00")).status).toBe(200);
		expect((await readHome()).twint).toBe("079 555 00 00");
		expect((await save("<b>")).status).toBe(400);
		expect((await save("")).status).toBe(200);
		expect((await readHome()).twint).toBeNull();
	});

	it("refuses bad values, and people who are not logged in", async () => {
		const cookie = cookies["Camille"] ?? "";
		for (const wrong of [{ title: "" }, { pickup: "x".repeat(101) }]) {
			const response = await postJson("/api/orders", { ...body(), ...wrong }, { cookie });
			expect(response.status).toBe(400);
		}
		const values = { ...SHOP, name: "x" };
		for (const wrong of [
			{ link: "javascript:alert(1)" },
			{ icon: "javascript:alert(1)" },
			{ icon: "<b>" },
			{ icon: "abc" },
			{ shipping: -1 },
			{ shipping: 9.5 },
			{ box: { kg: 0, price: 1 } },
		]) {
			const response = await postJson("/api/shops", { ...values, ...wrong }, { cookie });
			expect(response.status).toBe(400);
		}
		for (const icon of ["🍊", "🌶️", "🧑‍🌾", "https://epicerie.example/a.png", null]) {
			const name = `Lieu ${String(icon).length}`;
			const response = await postJson("/api/shops", { ...values, name, icon }, { cookie });
			expect(response.status).toBe(200);
		}
		expect((await postJson("/api/orders", body())).status).toBe(401);
		expect((await getJson("/api/home", "")).status).toBe(401);
	});
});

it.each([
	["12.50", 1250],
	["12,5", 1250],
	[" 9 ", 900],
	["19.99", 1999],
	["-1", null],
	["1.234", null],
	["", null],
	["abc", null],
])("reads the amount %s", (text, amount) => {
	expect(toCentimes(text)).toBe(amount);
});
