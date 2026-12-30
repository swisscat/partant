import type { Choice, Idea, Order, Shop } from "@partant/core/order-math";
import { askPasskey, createPasskey } from "./passkeys.ts";

export interface User {
	id: string;
	displayName: string;
	isAdmin: boolean;
}

export interface Group {
	link: string | null;
	members: Array<User>;
}

const MESSAGES: Record<string, string> = {
	link_invalid: "Ce lien ne marche plus. Demandez le nouveau dans le groupe.",
	invitation_invalid: "Ce lien n’est pas encore activé, a déjà servi ou a expiré.",
	group_full: "Le groupe est complet.",
	name_invalid: "Entrez un prénom, avec des lettres seulement.",
	name_taken: "Ce prénom est déjà pris. Ajoutez une initiale, par exemple.",
	member_busy:
		"Cette personne participe à une commande en cours. Terminez-la ou annulez-la d’abord.",
	order_unknown: "Cette commande n’existe plus.",
	order_closed: "La commande est close.",
	order_changed: "La commande vient de changer. Vérifiez-la, puis recommencez.",
	not_starter: "Seule la personne qui a lancé la commande peut faire cela.",
	not_yours: "Cela appartient à quelqu’un d’autre.",
	not_now: "Ce n’est pas possible à cette étape.",
	below_minimum: "Le minimum n’est pas atteint.",
	not_full: "La caisse n’est pas complète.",
	nobody_in: "Personne ne participe encore.",
	not_settled: "Il reste des paiements ou des retraits.",
	twint_missing: "Ajoutez d’abord votre numéro TWINT.",
	deadline_past: "La date limite doit être dans le futur.",
	too_many: "Il y en a trop.",
	shop_taken: "Ce lieu existe déjà.",
	connection_invalid: "Cette demande n’est pas valable. Recommencez depuis Claude.",
	bad_request: "Vérifiez ce que vous avez entré.",
	member_unknown: "Cette personne n’est plus dans le groupe.",
	unauthorized: "Reconnectez-vous.",
	passkey_rejected: "La confirmation a été refusée. Réessayez.",
	too_many_requests: "Trop d’essais. Attendez une minute.",
};

/** The server answered, and refused. */
export class ApiError extends Error {
	readonly status: number;

	constructor(status: number, code: string) {
		super(MESSAGES[code] ?? "Une erreur est survenue. Réessayez.");
		this.name = "ApiError";
		this.status = status;
	}
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
	const response = await fetch(path, { ...init, signal: AbortSignal.timeout(15_000) });
	if (!response.ok) {
		const { error } = await response
			.json()
			.then((body: { error?: string }) => body)
			.catch(() => ({ error: "" }));
		throw new ApiError(response.status, error ?? "");
	}
	// oxlint-disable-next-line typescript/no-unsafe-assignment -- the server is ours
	const result: T = await response.json();
	return result;
}

const post = <T>(path: string, body: object = {}): Promise<T> =>
	call(path, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body),
	});

export async function logIn(): Promise<void> {
	const credential = await askPasskey(() => post("/api/login/options"));
	await post("/api/login", { credential });
}

/** With the group link. */
export async function join(token: string, name: string): Promise<void> {
	const credential = await createPasskey(() => post("/api/join/options", { token, name }));
	await post("/api/register", { credential });
}

/** With a personal link. */
export async function acceptInvitation(token: string): Promise<void> {
	const credential = await createPasskey(() => post("/api/invitations/options", { token }));
	await post("/api/register", { credential });
}

export const logOut = () => post("/api/logout");

export interface HomeData {
	user: User;
	orders: Array<Order>;
	ideas: Array<Idea>;
	shops: Array<Shop>;
	/** Their own number, to be paid. */
	twint: string | null;
	/** Only for admins. */
	backupAt: number | null;
}

/** Returns null when nobody is logged in. */
export const getHome = (): Promise<HomeData | null> =>
	call<HomeData>("/api/home").catch((error: unknown) => {
		if (error instanceof ApiError && error.status === 401) {
			return null;
		}
		throw error;
	});

type Item = { productId: string } | { product: NewProduct };
export interface NewProduct {
	name: string;
	size?: string;
	link?: string | null;
	price: number;
}

/** See OrderChange in packages/core. */
export type Change =
	| { type: "want"; min: number; max: number; guest?: string }
	| { type: "add"; items: Array<{ item: Item; quantity: number }>; guest?: string }
	| { type: "quantity"; lines: Array<{ id: string; quantity: number }> }
	| { type: "remove"; participantId: string }
	| { type: "edit"; title: string; deadline: number; pickup: string; allowsBelow?: boolean }
	| { type: "close"; version: number }
	| {
			type: "prices";
			lines: Array<{ id: string; price: number; isMissing: boolean }>;
			boxPrice?: number;
			shipping: number;
	  }
	| { type: "ask" | "ready" | "paid" | "finish" | "cancel" }
	| { type: "confirm"; participantId: string; payment: "due" | "confirmed" }
	| { type: "collected"; participantId: string; isCollected: boolean };

export interface NewOrder {
	title: string;
	shopId: string;
	deadline: number;
	pickup: string;
	allowsBelow: boolean;
}

export type ShopValues = Omit<Shop, "id" | "products"> & { id?: string };

export type IdeaChange =
	| { type: "add"; text: string }
	| { type: "vote"; id: string; isIn: boolean }
	| { type: "remove"; id: string };

export const startOrder = (order: NewOrder) => post<Order>("/api/orders", order);
export const changeOrder = (id: string, change: Change) =>
	post<Order>("/api/orders/change", { id, change });
export const deleteOrder = (id: string) => post("/api/orders/delete", { id });
export const changeIdeas = (change: IdeaChange) => post<Array<Idea>>("/api/ideas", change);
export const saveTwint = (twint: string) => post("/api/twint", { twint });
export const saveShop = (shop: ShopValues) => post<Shop>("/api/shops", shop);
export const getProducts = (shopId: string) => call<Array<Choice>>(`/api/products?id=${shopId}`);

export const getConnection = (query: string) =>
	post<{ user: User; redirectHost: string }>("/api/oauth/details", { query });
export const approveConnection = (query: string) =>
	post<{ redirectTo: string }>("/api/oauth/approve", { query });

export const getGroup = () => call<Group>("/api/group");
export const replaceLink = () => post<Group>("/api/group/link");
export const createRecovery = (userId: string) =>
	post<{ token: string }>("/api/group/recovery", { userId });
export const removeMember = (userId: string) => post<Group>("/api/group/remove", { userId });
