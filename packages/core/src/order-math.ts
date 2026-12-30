// Also runs on the phone: no library and no server code here. Amounts are in centimes.

export type Kind = "basket" | "box";
export type Split = "spent" | "equal";
export type Stage = "open" | "ordered" | "ready" | "done" | "cancelled";
export type Payment = "due" | "said" | "confirmed";

export interface Line {
	id: string;
	productId: string | null;
	name: string;
	size: string;
	link: string | null;
	image: string | null;
	price: number;
	quantity: number;
	isMissing: boolean;
}

export interface Participant {
	id: string;
	userId: string | null;
	name: string;
	isGuest: boolean;
	addedBy: string | null;
	minKg: number | null;
	maxKg: number | null;
	/** Set when the order is placed. */
	kg: number | null;
	payment: Payment;
	isCollected: boolean;
	lines: Array<Line>;
}

export interface Order {
	id: string;
	kind: Kind;
	title: string;
	shop: Pick<Shop, "id" | "name" | "link" | "icon">;
	starter: { id: string | null; name: string };
	deadline: number;
	pickup: string;
	/** Only for the people in the order. */
	twint: string | null;
	shipping: number;
	/** Shipping is free above it. People see it as a minimum. */
	freeAbove: number | null;
	/** The starter accepts to order for less: everyone then shares the shipping. */
	allowsBelow: boolean;
	split: Split;
	boxKg: number | null;
	boxPrice: number | null;
	stage: Stage;
	isPaymentAsked: boolean;
	version: number;
	participants: Array<Participant>;
}

/** Where the group orders. */
export interface Shop {
	id: string;
	name: string;
	link: string | null;
	shipping: number;
	freeAbove: number | null;
	/** An emoji, or the https address of a small square picture. */
	icon: string | null;
	split: Split;
	/** When it is ordered from in whole boxes, shared by weight. Otherwise everyone picks items. */
	box: { kg: number; price: number } | null;
	products: number;
}

export interface Product {
	id: string;
	name: string;
	size: string;
	link: string | null;
	image: string | null;
	price: number;
	priceAt: number;
	isAvailable: boolean;
	/** Someone in the group has ordered it. */
	isKnown: boolean;
}

/** A product that can be picked now. */
export type Choice = Pick<Product, "id" | "name" | "size" | "image" | "price" | "isKnown">;

export interface Idea {
	id: string;
	text: string;
	userId: string;
	names: Array<string>;
	isIn: boolean;
}

export interface Fill {
	/** Requested, and the most people would take. */
	min: number;
	max: number;
	/** The whole boxes to aim for, in kg. */
	goal: number;
	isFull: boolean;
	/** Missing to reach the goal, even if everyone takes their most. */
	missing: number;
	/** Too much for one box less. */
	extra: number;
	/** Per participant. */
	kg: Map<string, number>;
}

/** Everyone gets what they want, then one more kg each in turn up to their most, until the boxes are full. */
export function fillBoxes({ boxKg, participants }: Pick<Order, "boxKg" | "participants">): Fill {
	const size = boxKg ?? 1;
	const wants = participants.map(({ id, minKg, maxKg }) => ({
		id,
		min: minKg ?? 0,
		max: maxKg ?? 0,
	}));
	const min = wants.reduce((sum, want) => sum + want.min, 0);
	const max = wants.reduce((sum, want) => sum + want.max, 0);
	const goal = Math.max(1, Math.ceil(min / size)) * size;
	const isFull = min > 0 && goal <= max;
	const kg = new Map(wants.map((want) => [want.id, want.min]));
	let left = isFull ? goal - min : 0;
	while (left > 0) {
		for (const want of wants) {
			const has = kg.get(want.id) ?? 0;
			if (left > 0 && has < want.max) {
				kg.set(want.id, has + 1);
				left -= 1;
			}
		}
	}
	return { min, max, goal, isFull, missing: Math.max(0, goal - max), extra: min % size, kg };
}

const round5 = (centimes: number): number => Math.round(centimes / 5) * 5;

export interface Shares {
	goods: number;
	shipping: number;
	total: number;
	/** What each participant owes, or for the starter costs. */
	owed: Map<string, number>;
	/** What each one spends on goods. */
	spent: Map<string, number>;
}

/** Shares are rounded to 5 centimes. The starter's own one absorbs the difference. */
export function shareCosts(order: Order): Shares {
	const kg = order.kind === "box" ? fillBoxes(order).kg : null;
	const spent = new Map<string, number>();
	for (const person of order.participants) {
		const amount = kg
			? ((person.kg ?? kg.get(person.id) ?? 0) * (order.boxPrice ?? 0)) / (order.boxKg ?? 1)
			: person.lines
					.filter(({ isMissing }) => !isMissing)
					.reduce((sum, { price, quantity }) => sum + price * quantity, 0);
		if (amount > 0) {
			spent.set(person.id, amount);
		}
	}
	const goods = Math.round([...spent.values()].reduce((sum, amount) => sum + amount, 0));
	// Without the starter's agreement it is never ordered below the minimum, so nobody would pay shipping.
	const isFree =
		goods === 0 || (order.freeAbove !== null && (!order.allowsBelow || goods > order.freeAbove));
	const shipping = isFree ? 0 : order.shipping;
	const owed = new Map<string, number>();
	for (const [id, amount] of spent) {
		owed.set(
			id,
			round5(
				amount + (order.split === "equal" ? shipping / spent.size : (shipping * amount) / goods),
			),
		);
	}
	const starter = order.participants.find(
		({ id, userId }) => userId !== null && userId === order.starter.id && spent.has(id),
	);
	const total = goods + shipping;
	if (starter) {
		const others = [...owed].reduce(
			(sum, [id, amount]) => sum + (id === starter.id ? 0 : amount),
			0,
		);
		owed.set(starter.id, total - others);
	}
	return { goods, shipping, total, owed, spent };
}

/** What must still be added before the order can be placed, or 0. */
export function missingAmount(order: Order): number {
	if (order.freeAbove === null || order.allowsBelow) {
		return 0;
	}
	// The shop ships for free strictly above it, and prices go by 5 centimes.
	return Math.max(0, order.freeAbove + 5 - shareCosts(order).goods);
}

/** What to put in the shop's basket: the same product is counted once. */
export function shoppingList(order: Order): Array<Line> {
	const items = new Map<string, Line>();
	for (const line of order.participants.flatMap(({ lines }) => lines)) {
		if (!line.isMissing) {
			const key = `${line.productId ?? ""}|${line.name}|${line.size}|${line.price}`;
			const same = items.get(key);
			items.set(key, { ...line, quantity: line.quantity + (same?.quantity ?? 0) });
		}
	}
	return [...items.values()];
}

export const isStarter = (order: Order, userId: string): boolean => order.starter.id === userId;

export const findMine = (order: Order, userId: string): Participant | undefined =>
	order.participants.find((person) => person.userId === userId);

/** Baskets can be changed until the deadline. */
export const canJoin = (order: Order, now: number): boolean =>
	order.stage === "open" && now < order.deadline;

/** Everything paid and collected. The starter pays the shop, not themselves. */
export const isSettled = (order: Order): boolean => {
	const { owed } = shareCosts(order);
	return order.participants
		.filter(({ id }) => owed.has(id))
		.every(
			({ userId, payment, isCollected }) =>
				isCollected && (payment === "confirmed" || userId === order.starter.id),
		);
};

export type Todo =
	| { type: "close" | "ask" | "arrived" | "collect" | "finish" }
	| { type: "pay"; amount: number }
	| { type: "confirm"; count: number };

/** What this person has to do now in this order. */
export function todosOf(order: Order, userId: string, now: number): Array<Todo> {
	const mine = findMine(order, userId);
	const { owed } = shareCosts(order);
	const amount = mine ? owed.get(mine.id) : undefined;
	const todos: Array<Todo> = [];
	if (isStarter(order, userId)) {
		if (order.stage === "open" && now >= order.deadline) {
			todos.push({ type: "close" });
		}
		if (order.stage === "ordered") {
			todos.push({ type: order.isPaymentAsked ? "arrived" : "ask" });
		}
		const count = order.participants.filter(({ payment }) => payment === "said").length;
		if (count > 0 && order.stage !== "cancelled") {
			todos.push({ type: "confirm", count });
		}
		if (order.stage === "ready" && isSettled(order)) {
			todos.push({ type: "finish" });
		}
	} else if (
		amount !== undefined &&
		order.isPaymentAsked &&
		mine?.payment === "due" &&
		(order.stage === "ordered" || order.stage === "ready")
	) {
		todos.push({ type: "pay", amount });
	}
	if (order.stage === "ready" && amount !== undefined && mine?.isCollected === false) {
		todos.push({ type: "collect" });
	}
	return todos;
}

/** 1250 gives "12.50". */
export const francs = (centimes: number): string => (centimes / 100).toFixed(2);

/** Reads "12.50", "12,5" or "12" as centimes. Returns null when it is not an amount. */
export function toCentimes(text: string): number | null {
	const clean = text.trim().replace(",", ".");
	return /^\d{1,6}(?:\.\d{1,2})?$/.test(clean) ? Math.round(Number(clean) * 100) : null;
}
