import type { User } from "@partant/core";
import {
	changeIdeas,
	changeOrder,
	deleteOrder,
	getIdeas,
	getOrder,
	getOrders,
	getBackupTime,
	getChoicesJson,
	getShops,
	getTwint,
	MAX_KG,
	MAX_LINES,
	saveShop,
	saveTwint,
	startOrder,
} from "@partant/core";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { badRequest, json, jsonText, readBody } from "./http.ts";

const MAX_AMOUNT = 10_000_000;
/** Per change: each one is a query, out of 50 per request. */
export const MAX_ITEMS = 10;
const id = z.uuid();
export const amount = z.number().int().min(0).max(MAX_AMOUNT);
export const price = amount.min(1);
const kg = z.number().int().min(1).max(MAX_KG);
export const quantity = z.number().int().min(1).max(99);
export const line = (max: number) => z.string().trim().min(1).max(max);
export const link = z
	.string()
	.trim()
	.max(500)
	.regex(/^https:\/\/[^\s"'<>]+$/);
/** An emoji, or the address of a small square picture. */
export const icon = z.union([
	z
		.string()
		.max(20)
		.regex(/^\p{RGI_Emoji}$/v),
	link,
]);
const guest = line(30).optional();
const time = z.number().int().positive();

const shopValues = {
	name: line(60),
	link: link.nullable(),
	shipping: amount,
	freeAbove: amount.nullable(),
	icon: icon.nullable().default(null),
	split: z.enum(["spent", "equal"]).default("spent"),
	box: z.object({ kg, price }).nullable().default(null),
};
export const orderValues = {
	title: line(60),
	pickup: z.string().trim().max(100).default(""),
	allowsBelow: z.boolean().optional(),
};
const startBody = z.object({
	...orderValues,
	shopId: id,
	deadline: time,
});
const product = z.object({
	name: line(160),
	size: z.string().trim().max(160).optional(),
	link: link.nullable().optional(),
	price,
});
const changeBody = z.object({
	id,
	change: z.discriminatedUnion("type", [
		z.object({ type: z.literal("want"), min: kg, max: kg, guest }),
		z.object({
			type: z.literal("add"),
			items: z
				.array(
					z.object({
						item: z.union([z.object({ productId: id }), z.object({ product })]),
						quantity,
					}),
				)
				.min(1)
				.max(MAX_ITEMS),
			guest,
		}),
		z.object({
			type: z.literal("quantity"),
			lines: z
				.array(z.object({ id, quantity: quantity.or(z.literal(0)) }))
				.min(1)
				.max(MAX_ITEMS),
		}),
		z.object({ type: z.literal("remove"), participantId: id }),
		z.object({ type: z.literal("edit"), ...orderValues, deadline: time }),
		z.object({ type: z.literal("close"), version: time }),
		z.object({
			type: z.literal("prices"),
			lines: z.array(z.object({ id, price, isMissing: z.boolean() })).max(MAX_LINES),
			boxPrice: price.optional(),
			shipping: amount,
		}),
		z.object({ type: z.enum(["ask", "ready", "paid", "finish", "cancel"]) }),
		z.object({
			type: z.literal("confirm"),
			participantId: id,
			payment: z.enum(["due", "said", "confirmed"]),
		}),
		z.object({ type: z.literal("collected"), participantId: id, isCollected: z.boolean() }),
	]),
});
export const ideaText = line(80);
const ideaBody = z.discriminatedUnion("type", [
	z.object({ type: z.literal("add"), text: ideaText }),
	z.object({ type: z.literal("vote"), id, isIn: z.boolean() }),
	z.object({ type: z.literal("remove"), id }),
]);
const shopBody = z.object({ id: id.optional(), ...shopValues });
const idBody = z.object({ id });
/** Empty to remove it. */
const twintBody = z.object({
	twint: z
		.string()
		.trim()
		.regex(/^(\+?[\d ]{9,18})?$/),
});

/** Orders, ideas, shops and their products. Returns null for any other request. */
export async function handleOrders(
	request: Request,
	pathname: string,
	user: User,
): Promise<Response | null> {
	const actor = { user, via: "app" } as const;
	if (request.method === "GET") {
		if (pathname === "/api/home") {
			const [orders, ideas, shops, twint, backupAt] = await Promise.all([
				getOrders(env.DB, user.id),
				getIdeas(env.DB, user.id),
				getShops(env.DB),
				getTwint(env.DB, user.id),
				user.isAdmin ? getBackupTime(env.DB) : null,
			]);
			return json({ user, orders, ideas, shops, twint, backupAt });
		}
		const { searchParams } = new URL(request.url);
		const wanted = id.safeParse(searchParams.get("id"));
		if (pathname === "/api/order") {
			return wanted.success ? json(await getOrder(env.DB, user.id, wanted.data)) : badRequest();
		}
		if (pathname === "/api/products") {
			return wanted.success ? jsonText(await getChoicesJson(env.DB, wanted.data)) : badRequest();
		}
		return null;
	}
	if (request.method !== "POST") {
		return null;
	}
	switch (pathname) {
		case "/api/orders": {
			const body = await readBody(request, startBody);
			return body ? json(await startOrder(env.DB, actor, body)) : badRequest();
		}
		case "/api/orders/change": {
			const body = await readBody(request, changeBody);
			return body ? json(await changeOrder(env.DB, actor, body.id, body.change)) : badRequest();
		}
		case "/api/orders/delete": {
			const body = await readBody(request, idBody);
			if (!body) {
				return badRequest();
			}
			await deleteOrder(env.DB, actor, body.id);
			return json({ ok: true });
		}
		case "/api/ideas": {
			const body = await readBody(request, ideaBody);
			return body ? json(await changeIdeas(env.DB, actor, body)) : badRequest();
		}
		case "/api/shops": {
			const body = await readBody(request, shopBody);
			return body ? json(await saveShop(env.DB, body, body.id)) : badRequest();
		}
		case "/api/twint": {
			const body = await readBody(request, twintBody);
			if (!body) {
				return badRequest();
			}
			await saveTwint(env.DB, user.id, body.twint);
			return json({ ok: true });
		}
		default:
			return null;
	}
}
