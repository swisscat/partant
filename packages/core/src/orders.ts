import type { User } from "./auth.ts";
import { AppError } from "./errors.ts";
import type { Idea, Kind, Line, Order, Participant, Payment, Split, Stage } from "./order-math.ts";
import {
	canJoin,
	fillBoxes,
	findMine,
	isSettled,
	isStarter,
	missingAmount,
	shareCosts,
} from "./order-math.ts";
import type { ProductValues } from "./shops.ts";
import { saveProducts } from "./shops.ts";

export interface Actor {
	user: User;
	via: "app" | "claude";
}

export const MAX_LINES = 200;
export const MAX_PARTICIPANTS = 100;
const MAX_ACTIVE_ORDERS = 50;
const PAST_ORDERS = 20;
const MAX_IDEAS = 50;
export const MAX_KG = 1000;

type Row<T, Flags extends string> = Omit<T, Flags> & Record<Flags, number>;

interface OrderRow {
	id: string;
	kind: Kind;
	title: string;
	shopId: string;
	shopName: string;
	shopLink: string | null;
	shopIcon: string | null;
	starterId: string | null;
	starterName: string | null;
	deadline: number;
	pickup: string;
	twint: string | null;
	shipping: number;
	freeAbove: number | null;
	allowsBelow: number;
	split: Split;
	boxKg: number | null;
	boxPrice: number | null;
	stage: Stage;
	isPaymentAsked: number;
	version: number;
}

type ParticipantRow = Row<Omit<Participant, "lines" | "isGuest">, "isCollected"> & {
	orderId: string;
};
type LineRow = Row<Line, "isMissing"> & { participantId: string };

/** `chosen` is a query for order IDs, with its values. */
async function loadOrders(
	db: D1Database,
	userId: string,
	chosen: string,
	values: Array<string | number>,
): Promise<Array<Order>> {
	const [orders, people, lines] = await db.batch([
		db
			.prepare(
				`SELECT o.id, o.kind, o.title, o.shop_id AS shopId, s.name AS shopName, s.link AS shopLink,
				   s.icon AS shopIcon,
				   o.starter_id AS starterId, u.display_name AS starterName, o.deadline, o.pickup, u.twint, o.shipping,
				   o.free_above AS freeAbove, o.allows_below AS allowsBelow, o.split, o.box_kg AS boxKg, o.box_price AS boxPrice, o.stage,
				   o.is_payment_asked AS isPaymentAsked, o.version
				 FROM orders o JOIN shops s ON s.id = o.shop_id LEFT JOIN users u ON u.id = o.starter_id
				 WHERE o.id IN (${chosen}) ORDER BY o.deadline, o.created_at`,
			)
			.bind(...values),
		db
			.prepare(
				`SELECT p.id, p.order_id AS orderId, p.user_id AS userId, p.added_by AS addedBy,
				   coalesce(u.display_name, p.guest_name) AS name, p.min_kg AS minKg, p.max_kg AS maxKg, p.kg,
				   p.payment, p.is_collected AS isCollected
				 FROM participants p LEFT JOIN users u ON u.id = p.user_id
				 WHERE p.order_id IN (${chosen}) ORDER BY p.created_at, p.rowid`,
			)
			.bind(...values),
		db
			.prepare(
				`SELECT l.id, l.participant_id AS participantId, l.product_id AS productId, l.name, l.size, l.link,
				   l.image, l.price, l.quantity, l.is_missing AS isMissing
				 FROM lines l JOIN participants p ON p.id = l.participant_id
				 WHERE p.order_id IN (${chosen}) ORDER BY l.created_at, l.rowid`,
			)
			.bind(...values),
	]);
	const linesOf = Map.groupBy(
		(lines?.results ?? []) as Array<LineRow>,
		({ participantId }) => participantId,
	);
	const peopleOf = Map.groupBy(
		(people?.results ?? []) as Array<ParticipantRow>,
		(row) => row.orderId,
	);
	return ((orders?.results ?? []) as Array<OrderRow>).map(
		({ shopId, shopName, shopLink, shopIcon, starterId, starterName, twint, ...row }) => {
			const participants = (peopleOf.get(row.id) ?? []).map(({ orderId: _, ...person }) => ({
				...person,
				isGuest: person.userId === null,
				isCollected: person.isCollected === 1,
				lines: (linesOf.get(person.id) ?? []).map(({ participantId: __, ...line }) => ({
					...line,
					isMissing: line.isMissing === 1,
				})),
			}));
			// The TWINT number is a phone number: only for those who need it, once they do.
			const isInside =
				starterId === userId ||
				participants.some((person) => person.userId === userId || person.addedBy === userId);
			return {
				...row,
				shop: { id: shopId, name: shopName, link: shopLink, icon: shopIcon },
				starter: { id: starterId, name: starterName ?? "Ancien membre" },
				twint: starterId === userId || (isInside && row.isPaymentAsked === 1) ? twint : null,
				isPaymentAsked: row.isPaymentAsked === 1,
				allowsBelow: row.allowsBelow === 1,
				participants,
			};
		},
	);
}

export async function getOrder(db: D1Database, userId: string, id: string): Promise<Order> {
	const [order] = await loadOrders(db, userId, "?", [id]);
	if (!order) {
		throw new AppError("order_unknown");
	}
	return order;
}

/** The current orders, and the latest past ones. */
export const getOrders = (db: D1Database, userId: string): Promise<Array<Order>> =>
	loadOrders(
		db,
		userId,
		`SELECT id FROM orders WHERE stage IN ('open', 'ordered', 'ready') UNION ALL
		 SELECT id FROM (SELECT id FROM orders WHERE stage IN ('done', 'cancelled')
		   ORDER BY updated_at DESC LIMIT ${PAST_ORDERS})`,
		[],
	);

export interface OrderValues {
	title: string;
	shopId: string;
	deadline: number;
	/** May be empty: they can agree on it later. */
	pickup: string;
	allowsBelow?: boolean | undefined;
}

/** Takes the shipping, and the box to share if any, from the shop. */
export async function startOrder(
	db: D1Database,
	{ user, via }: Actor,
	{ title, shopId, deadline, pickup, allowsBelow = false }: OrderValues,
): Promise<Order> {
	const now = Date.now();
	if (deadline <= now) {
		throw new AppError("deadline_past");
	}
	const id = crypto.randomUUID();
	const { meta } = await db
		.prepare(
			`INSERT INTO orders (id, kind, title, shop_id, starter_id, deadline, pickup, twint, shipping, free_above,
			   allows_below, split, box_kg, box_price, created_at, updated_at, updated_via)
			 SELECT ?1, iif(box_kg IS NULL, 'basket', 'box'), ?2, id, ?4, ?5, ?6, '', shipping,
			   iif(box_kg IS NULL, free_above, NULL), ?9, split, box_kg, box_price, ?7, ?7, ?8 FROM shops WHERE id = ?3
			   AND (SELECT count(*) FROM orders WHERE stage IN ('open', 'ordered', 'ready')) < ${MAX_ACTIVE_ORDERS}`,
		)
		.bind(id, title, shopId, user.id, deadline, pickup, now, via, allowsBelow ? 1 : 0)
		.run();
	if (!meta.changes) {
		const shop = await db.prepare("SELECT 1 FROM shops WHERE id = ?").bind(shopId).first();
		throw new AppError(shop ? "too_many" : "shop_unknown");
	}
	return getOrder(db, user.id, id);
}

/** An item from the shop's products, or a new one, which is then added to them. */
export type Item = { productId: string } | { product: ProductValues };

export type OrderChange =
	/** For oneself, or for a neighbour without a phone. */
	| { type: "want"; min: number; max: number; guest?: string | undefined }
	| {
			type: "add";
			items: Array<{ item: Item; quantity: number }>;
			guest?: string | undefined;
	  }
	/** 0 removes the line. */
	| { type: "quantity"; lines: Array<{ id: string; quantity: number }> }
	/** Leaves, or takes someone out. */
	| { type: "remove"; participantId: string }
	| {
			type: "edit";
			title: string;
			deadline: number;
			pickup: string;
			allowsBelow?: boolean | undefined;
	  }
	/** Placed in the shop. The version is the one the starter saw. */
	| { type: "close"; version: number }
	/** What was really paid. */
	| {
			type: "prices";
			lines: Array<{ id: string; price: number; isMissing: boolean }>;
			boxPrice?: number | undefined;
			shipping: number;
	  }
	| { type: "ask" }
	| { type: "ready" }
	| { type: "paid" }
	| { type: "confirm"; participantId: string; payment: Payment }
	| { type: "collected"; participantId: string; isCollected: boolean }
	| { type: "finish" }
	| { type: "cancel" };

function requireThat(condition: boolean, code: ConstructorParameters<typeof AppError>[0]): void {
	if (!condition) {
		throw new AppError(code);
	}
}

/** What a change writes, besides the order's version. Everything is checked against `order` first. */
async function plan(
	db: D1Database,
	{ user }: Actor,
	order: Order,
	change: OrderChange,
): Promise<Array<D1PreparedStatement>> {
	const now = Date.now();
	const mine = findMine(order, user.id);
	const isMyOrder = isStarter(order, user.id);
	const set = (values: string, ...bound: Array<string | number | null>) =>
		db.prepare(`UPDATE orders SET ${values} WHERE id = ?`).bind(...bound, order.id);
	const personIn = (id: string): Participant => {
		const person = order.participants.find((other) => other.id === id);
		if (!person) {
			throw new AppError("member_unknown");
		}
		return person;
	};
	const isMine = (person: Participant) => person.userId === user.id || person.addedBy === user.id;
	const removeParticipant = (id: string) => [
		db.prepare("DELETE FROM lines WHERE participant_id = ?").bind(id),
		db.prepare("DELETE FROM participants WHERE id = ?").bind(id),
	];
	/** Finds who the change is for, or adds them. */
	const participant = (guest: string | undefined) => {
		requireThat(canJoin(order, now), "order_closed");
		const name = guest?.trim();
		const known = name
			? order.participants.find((other) => other.isGuest && other.name === name)
			: mine;
		if (known) {
			requireThat(isMine(known) || isMyOrder, "not_yours");
			return { id: known.id, create: [] };
		}
		requireThat(order.participants.length < MAX_PARTICIPANTS, "too_many");
		const id = crypto.randomUUID();
		const create = db
			.prepare(
				`INSERT INTO participants (id, order_id, user_id, guest_name, added_by, min_kg, max_kg, created_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			.bind(
				id,
				order.id,
				name ? null : user.id,
				name ?? null,
				name ? user.id : null,
				order.kind === "box" ? 1 : null,
				order.kind === "box" ? 1 : null,
				now,
			);
		return { id, create: [create] };
	};

	switch (change.type) {
		case "want": {
			requireThat(order.kind === "box", "not_now");
			requireThat(change.min >= 1 && change.max >= change.min, "amount_invalid");
			const { id, create } = participant(change.guest);
			return [
				...create,
				db
					.prepare("UPDATE participants SET min_kg = ?, max_kg = ? WHERE id = ?")
					.bind(change.min, change.max, id),
			];
		}
		case "add": {
			requireThat(order.kind === "basket", "not_now");
			const { id, create } = participant(change.guest);
			const count = order.participants.reduce((sum, { lines }) => sum + lines.length, 0);
			requireThat(count + change.items.length <= MAX_LINES, "too_many");
			const added = change.items.flatMap(({ item }) => ("product" in item ? [item.product] : []));
			const newIds = added.length > 0 ? await saveProducts(db, order.shop.id, added) : [];
			const wanted = new Map<string, number>();
			for (const { item, quantity } of change.items) {
				const productId = "product" in item ? (newIds.shift() ?? "") : item.productId;
				wanted.set(productId, (wanted.get(productId) ?? 0) + quantity);
			}
			const { results: products } = await db
				.prepare(
					`SELECT id, name, size, link, image, price FROM products
					 WHERE shop_id = ? AND id IN (SELECT value FROM json_each(?))`,
				)
				.bind(order.shop.id, JSON.stringify([...wanted.keys()]))
				.all<Pick<Line, "id" | "name" | "size" | "link" | "image" | "price">>();
			requireThat(products.length === wanted.size, "product_unknown");
			// The database returns them in any order: keep the one they were chosen in.
			const place = new Map([...wanted.keys()].map((productId, index) => [productId, index]));
			products.sort((one, other) => (place.get(one.id) ?? 0) - (place.get(other.id) ?? 0));
			const lines = order.participants.find((other) => other.id === id)?.lines ?? [];
			return [
				...create,
				...products.map((product) => {
					const quantity = wanted.get(product.id) ?? 1;
					const same = lines.find(
						(line) => line.productId === product.id && line.price === product.price,
					);
					return same
						? db
								.prepare("UPDATE lines SET quantity = quantity + ? WHERE id = ?")
								.bind(quantity, same.id)
						: db
								.prepare(
									`INSERT INTO lines (id, participant_id, product_id, name, size, link, image, price, quantity,
									   created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
								)
								.bind(
									crypto.randomUUID(),
									id,
									product.id,
									product.name,
									product.size,
									product.link,
									product.image,
									product.price,
									quantity,
									now,
								);
				}),
			];
		}
		case "quantity": {
			requireThat(canJoin(order, now) || (isMyOrder && order.stage === "open"), "order_closed");
			const quantities = new Map(change.lines.map(({ id, quantity }) => [id, quantity]));
			const owners = order.participants.filter(({ lines }) =>
				lines.some(({ id }) => quantities.has(id)),
			);
			const found = owners.flatMap(({ lines }) => lines.filter(({ id }) => quantities.has(id)));
			requireThat(found.length === quantities.size, "product_unknown");
			requireThat(isMyOrder || owners.every((owner) => isMine(owner)), "not_yours");
			return [
				...found.map(({ id }) => {
					const quantity = quantities.get(id) ?? 0;
					return quantity > 0
						? db.prepare("UPDATE lines SET quantity = ? WHERE id = ?").bind(quantity, id)
						: db.prepare("DELETE FROM lines WHERE id = ?").bind(id);
				}),
				// Someone with an empty basket is no longer in the order.
				...owners
					.filter(({ lines }) => lines.every(({ id }) => quantities.get(id) === 0))
					.map(({ id }) => db.prepare("DELETE FROM participants WHERE id = ?").bind(id)),
			];
		}
		case "remove": {
			const person = personIn(change.participantId);
			requireThat(canJoin(order, now) || (isMyOrder && order.stage === "open"), "order_closed");
			requireThat(isMine(person) || isMyOrder, "not_yours");
			return removeParticipant(person.id);
		}
		case "paid": {
			requireThat(order.isPaymentAsked && order.stage !== "cancelled", "not_now");
			requireThat(mine?.payment === "due" && !isMyOrder, "not_now");
			return [
				db.prepare("UPDATE participants SET payment = 'said' WHERE id = ?").bind(mine?.id ?? ""),
			];
		}
		case "collected": {
			const person = personIn(change.participantId);
			requireThat(order.stage === "ready", "not_now");
			requireThat(isMine(person) || isMyOrder, "not_yours");
			return [
				db
					.prepare("UPDATE participants SET is_collected = ? WHERE id = ?")
					.bind(change.isCollected ? 1 : 0, person.id),
			];
		}
		default:
	}

	// The rest is up to the person who started the order.
	requireThat(isMyOrder, "not_starter");
	switch (change.type) {
		case "edit": {
			requireThat(order.stage !== "done" && order.stage !== "cancelled", "not_now");
			const isMoved = change.deadline !== order.deadline;
			requireThat(!isMoved || order.stage === "open", "not_now");
			requireThat(!isMoved || change.deadline > now, "deadline_past");
			return [
				set(
					"title = ?, deadline = ?, pickup = ?, allows_below = ?",
					change.title,
					change.deadline,
					change.pickup,
					(change.allowsBelow ?? order.allowsBelow) ? 1 : 0,
				),
			];
		}
		case "close": {
			requireThat(order.stage === "open", "not_now");
			requireThat(order.version === change.version, "order_changed");
			requireThat(shareCosts(order).goods > 0, "nobody_in");
			if (order.kind === "basket") {
				requireThat(missingAmount(order) === 0, "below_minimum");
				return [set("stage = 'ordered'")];
			}
			const { isFull, kg } = fillBoxes(order);
			requireThat(isFull, "not_full");
			return [
				db
					.prepare(
						`UPDATE participants SET kg = (SELECT value FROM json_each(?1) WHERE key = participants.id)
						 WHERE order_id = ?2`,
					)
					.bind(JSON.stringify(Object.fromEntries(kg)), order.id),
				set("stage = 'ordered'"),
			];
		}
		case "prices": {
			requireThat(order.stage === "ordered" && !order.isPaymentAsked, "not_now");
			const known = new Set(order.participants.flatMap(({ lines }) => lines.map(({ id }) => id)));
			requireThat(
				change.lines.every(({ id }) => known.has(id)),
				"product_unknown",
			);
			const lines = JSON.stringify(
				change.lines.map(({ id, price, isMissing }) => ({ id, price, missing: isMissing ? 1 : 0 })),
			);
			return [
				db
					.prepare(
						`UPDATE lines SET price = j.price, is_missing = j.missing FROM (
						   SELECT value ->> 'id' AS id, value ->> 'price' AS price, value ->> 'missing' AS missing
						   FROM json_each(?)) AS j WHERE lines.id = j.id`,
					)
					.bind(lines),
				// The price really paid is the latest one known.
				db
					.prepare(
						`UPDATE products SET price = j.price, price_at = ?2 FROM (
						   SELECT l.product_id AS id, value ->> 'price' AS price FROM json_each(?1)
						   JOIN lines l ON l.id = value ->> 'id' WHERE value ->> 'missing' = 0) AS j
						 WHERE products.id = j.id AND products.price <> j.price`,
					)
					.bind(lines, now),
				set(
					"shipping = ?, free_above = NULL, box_price = ?",
					change.shipping,
					order.kind === "box" ? (change.boxPrice ?? order.boxPrice) : null,
				),
			];
		}
		case "ask":
			requireThat(order.stage === "ordered" && !order.isPaymentAsked, "not_now");
			requireThat(order.twint !== null, "twint_missing");
			return [set("is_payment_asked = 1")];
		case "ready":
			requireThat(order.stage === "ordered" && order.isPaymentAsked, "not_now");
			return [set("stage = 'ready'")];
		case "confirm": {
			requireThat(order.isPaymentAsked && order.stage !== "cancelled", "not_now");
			return [
				db
					.prepare("UPDATE participants SET payment = ? WHERE id = ?")
					.bind(change.payment, personIn(change.participantId).id),
			];
		}
		case "finish":
			requireThat(order.stage === "ready", "not_now");
			requireThat(isSettled(order), "not_settled");
			return [set("stage = 'done'")];
		case "cancel":
			requireThat(order.stage === "open" || order.stage === "ordered", "not_now");
			requireThat(!order.isPaymentAsked, "not_now");
			return [set("stage = 'cancelled'")];
		default:
			throw new AppError("not_now");
	}
}

const ATTEMPTS = 4;

/**
 * Makes one change, all or nothing. If someone else changed the order between reading and writing, starts again from
 * the new version.
 */
export async function changeOrder(
	db: D1Database,
	actor: Actor,
	id: string,
	change: OrderChange,
): Promise<Order> {
	for (let attempt = 1; ; attempt += 1) {
		// oxlint-disable-next-line no-await-in-loop -- each attempt needs the version the last one missed
		const order = await getOrder(db, actor.user.id, id);
		// oxlint-disable-next-line no-await-in-loop
		const statements = await plan(db, actor, order, change);
		try {
			// oxlint-disable-next-line no-await-in-loop
			await db.batch([
				db
					.prepare(
						`UPDATE orders SET version = CASE WHEN version = ?1 THEN version + 1 END, updated_at = ?2,
						   updated_via = ?3 WHERE id = ?4`,
					)
					.bind(order.version, Date.now(), actor.via, id),
				...statements,
			]);
			break;
		} catch (error) {
			if (!String(error).includes("orders.version")) {
				throw error;
			}
			if (attempt >= ATTEMPTS) {
				throw new AppError("order_changed", { cause: error });
			}
		}
	}
	return getOrder(db, actor.user.id, id);
}

/** Really deletes a finished or cancelled order, for everyone. */
export async function deleteOrder(db: D1Database, { user }: Actor, id: string): Promise<void> {
	const order = await getOrder(db, user.id, id);
	requireThat(isStarter(order, user.id), "not_starter");
	requireThat(order.stage === "done" || order.stage === "cancelled", "not_now");
	await db.batch([
		db
			.prepare(
				"DELETE FROM lines WHERE participant_id IN (SELECT id FROM participants WHERE order_id = ?)",
			)
			.bind(id),
		db.prepare("DELETE FROM participants WHERE order_id = ?").bind(id),
		db.prepare("DELETE FROM orders WHERE id = ?").bind(id),
	]);
}

export async function getIdeas(db: D1Database, userId: string): Promise<Array<Idea>> {
	const { results } = await db
		.prepare(
			`SELECT i.id, i.text, i.user_id AS userId, json_group_array(u.display_name) FILTER (WHERE u.id IS NOT NULL)
			   AS names, coalesce(max(u.id = ?1), 0) AS isIn
			 FROM ideas i LEFT JOIN idea_votes v ON v.idea_id = i.id LEFT JOIN users u ON u.id = v.user_id
			 GROUP BY i.id ORDER BY i.created_at DESC`,
		)
		.bind(userId)
		.all<{ id: string; text: string; userId: string; names: string; isIn: number }>();
	return results.map((idea) => {
		// oxlint-disable-next-line typescript/no-unsafe-assignment -- written by the query above
		const names: Array<string> = JSON.parse(idea.names);
		return { ...idea, names, isIn: idea.isIn === 1 };
	});
}

export type IdeaChange =
	| { type: "add"; text: string }
	| { type: "vote"; id: string; isIn: boolean }
	/** By the person who had it, or once it has become an order. */
	| { type: "remove"; id: string };

export async function changeIdeas(
	db: D1Database,
	{ user }: Actor,
	change: IdeaChange,
): Promise<Array<Idea>> {
	if (change.type === "add") {
		const id = crypto.randomUUID();
		await db.batch([
			db
				.prepare(
					`INSERT INTO ideas (id, text, user_id, created_at) SELECT ?, ?, ?, ?
					 WHERE (SELECT count(*) FROM ideas) < ${MAX_IDEAS}`,
				)
				.bind(id, change.text, user.id, Date.now()),
			db
				.prepare("INSERT INTO idea_votes (idea_id, user_id) SELECT id, ? FROM ideas WHERE id = ?")
				.bind(user.id, id),
		]);
	} else if (change.type === "vote") {
		await db
			.prepare(
				change.isIn
					? "INSERT OR IGNORE INTO idea_votes (idea_id, user_id) SELECT id, ?2 FROM ideas WHERE id = ?1"
					: "DELETE FROM idea_votes WHERE idea_id = ?1 AND user_id = ?2",
			)
			.bind(change.id, user.id)
			.run();
	} else {
		await db.batch([
			db
				.prepare(
					"DELETE FROM idea_votes WHERE idea_id IN (SELECT id FROM ideas WHERE id = ? AND user_id = ?)",
				)
				.bind(change.id, user.id),
			db.prepare("DELETE FROM ideas WHERE id = ? AND user_id = ?").bind(change.id, user.id),
		]);
	}
	return getIdeas(db, user.id);
}
