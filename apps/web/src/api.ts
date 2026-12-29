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

/** Returns null when nobody is logged in. */
export const getMe = (): Promise<User | null> =>
	call<{ user: User }>("/api/me").then(
		({ user }) => user,
		(error: unknown) => {
			if (error instanceof ApiError && error.status === 401) {
				return null;
			}
			throw error;
		},
	);

export const getGroup = () => call<Group>("/api/group");
export const replaceLink = () => post<Group>("/api/group/link");
export const createRecovery = (userId: string) =>
	post<{ token: string }>("/api/group/recovery", { userId });
export const removeMember = (userId: string) => post<Group>("/api/group/remove", { userId });
