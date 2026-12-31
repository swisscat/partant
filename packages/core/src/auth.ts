import { AppError } from "./errors.ts";
import { nameKey } from "./text.ts";

export interface User {
	id: string;
	displayName: string;
	isAdmin: boolean;
}

/** Limits the damage if the group link spreads. */
export const MAX_MEMBERS = 100;
export const INVITATION_SECONDS = 24 * 60 * 60;
export const SESSION_SECONDS = 180 * 24 * 60 * 60;

/** A secret of 256 bits. */
export const newToken = (): string =>
	crypto.getRandomValues(new Uint8Array(32)).toBase64({ alphabet: "base64url", omitPadding: true });

export async function hashToken(token: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
	return new Uint8Array(digest).toHex();
}

function cleanName(name: string): string {
	const displayName = name.trim().replaceAll(/\s+/g, " ").normalize("NFC");
	if (!/^\p{L}[\p{L} .'’-]{0,29}$/u.test(displayName)) {
		throw new AppError("name_invalid");
	}
	return displayName;
}

const isLinkValid = "EXISTS (SELECT 1 FROM group_link WHERE token = ?1)";

/** For someone who comes back: whoever has the group link can say who they are. Admins need a personal link. */
export async function getNames(
	db: D1Database,
	link: string,
): Promise<Array<{ id: string; displayName: string }>> {
	const [valid, members] = await db.batch([
		db.prepare(`SELECT 1 WHERE ${isLinkValid}`).bind(link),
		db.prepare(
			"SELECT id, display_name AS displayName FROM users WHERE is_admin = 0 ORDER BY name_key",
		),
	]);
	if (!valid?.results.length) {
		throw new AppError("link_invalid");
	}
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the columns selected above
	return (members?.results ?? []) as Array<{ id: string; displayName: string }>;
}

/** Two people may choose the same name at the same time. */
function refuseTakenName(error: unknown): never {
	if (String(error).includes("UNIQUE constraint failed: users.name_key")) {
		throw new AppError("name_taken");
	}
	throw error;
}

/** Creates an account with the group link, and returns a session token. */
export async function join(db: D1Database, link: string, name: string): Promise<string> {
	const displayName = cleanName(name);
	const userId = crypto.randomUUID();
	const token = newToken();
	const now = Date.now();
	// One transaction, so a link replaced in the meantime gives nothing.
	const [state, created] = await db
		.batch<{ isValid: number }>([
			db.prepare(`SELECT ${isLinkValid} AS isValid`).bind(link),
			db
				.prepare(
					`INSERT INTO users (id, display_name, created_at, name_key)
					 SELECT ?2, ?3, ?4, ?5 WHERE ${isLinkValid} AND (SELECT count(*) FROM users) < ?6`,
				)
				.bind(link, userId, displayName, now, nameKey(displayName), MAX_MEMBERS),
			db
				.prepare(
					`INSERT INTO sessions (token_hash, user_id, expires_at)
					 SELECT ?1, id, ?2 FROM users WHERE id = ?3`,
				)
				.bind(await hashToken(token), now + SESSION_SECONDS * 1000, userId),
		])
		.catch(refuseTakenName);
	if (!created?.meta.changes) {
		throw new AppError(state?.results[0]?.isValid ? "group_full" : "link_invalid");
	}
	return token;
}

/** Lets someone back into their account with the group link, and returns a session token. */
export async function rejoin(db: D1Database, link: string, userId: string): Promise<string> {
	const token = newToken();
	const now = Date.now();
	const [state, , created] = await db.batch<{ isValid: number }>([
		db.prepare(`SELECT ${isLinkValid} AS isValid`).bind(link),
		db.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now),
		db
			.prepare(
				`INSERT INTO sessions (token_hash, user_id, expires_at)
				 SELECT ?2, id, ?3 FROM users WHERE id = ?4 AND is_admin = 0 AND ${isLinkValid}`,
			)
			.bind(link, await hashToken(token), now + SESSION_SECONDS * 1000, userId),
	]);
	if (!created?.meta.changes) {
		throw new AppError(state?.results[0]?.isValid ? "member_unknown" : "link_invalid");
	}
	return token;
}

/** Uses up a personal link: creates the account if needed, and returns a session token. */
export async function acceptInvitation(db: D1Database, secret: string): Promise<string> {
	const link = await hashToken(secret);
	const token = newToken();
	const now = Date.now();
	const name = await db
		.prepare("SELECT display_name AS name FROM invitations WHERE token_hash = ?")
		.bind(link)
		.first<string>("name");
	// One transaction, so the link works only once.
	const [, created] = await db
		.batch([
			db
				.prepare(
					`INSERT INTO users (id, display_name, created_at, is_admin, name_key)
					 SELECT user_id, display_name, ?1, is_admin, ?3 FROM invitations
					 WHERE token_hash = ?2 AND expires_at > ?1 AND user_id NOT IN (SELECT id FROM users)`,
				)
				.bind(now, link, nameKey(name ?? "")),
			db
				.prepare(
					`INSERT INTO sessions (token_hash, user_id, expires_at)
					 SELECT ?1, user_id, ?2 FROM invitations WHERE token_hash = ?3 AND expires_at > ?4`,
				)
				.bind(await hashToken(token), now + SESSION_SECONDS * 1000, link, now),
			db.prepare("DELETE FROM invitations WHERE token_hash = ?").bind(link),
		])
		.catch(refuseTakenName);
	if (!created?.meta.changes) {
		throw new AppError("invitation_invalid");
	}
	return token;
}

/** Someone who connected Claude may have left the group since. */
export async function findUser(db: D1Database, id: string): Promise<User | null> {
	const user = await db
		.prepare("SELECT id, display_name AS displayName, is_admin AS isAdmin FROM users WHERE id = ?")
		.bind(id)
		.first<{ id: string; displayName: string; isAdmin: number }>();
	return user ? { ...user, isAdmin: user.isAdmin === 1 } : null;
}

/** Returns null when the session is unknown, expired or logged out. */
export async function findSessionUser(db: D1Database, token: string): Promise<User | null> {
	const user = await db
		.prepare(
			`SELECT u.id, u.display_name AS displayName, u.is_admin AS isAdmin
			 FROM sessions s JOIN users u ON u.id = s.user_id
			 WHERE s.token_hash = ? AND s.expires_at > ?`,
		)
		.bind(await hashToken(token), Date.now())
		.first<{ id: string; displayName: string; isAdmin: number }>();
	return user ? { ...user, isAdmin: user.isAdmin === 1 } : null;
}

export async function endSession(db: D1Database, token: string): Promise<void> {
	await db
		.prepare("DELETE FROM sessions WHERE token_hash = ?")
		.bind(await hashToken(token))
		.run();
}
