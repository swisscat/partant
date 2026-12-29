import { AuthError, hashToken, INVITATION_SECONDS, newToken } from "./auth.ts";

export interface Member {
	id: string;
	displayName: string;
	isAdmin: boolean;
}

export interface Group {
	/** The secret of the current link, or null before the first one. */
	link: string | null;
	members: Array<Member>;
}

/** What an admin sees. */
export async function getGroup(db: D1Database): Promise<Group> {
	const [link, members] = await Promise.all([
		db.prepare("SELECT token FROM group_link").first<string>("token"),
		db
			.prepare(
				`SELECT id, display_name AS displayName, is_admin AS isAdmin
				 FROM users ORDER BY name_key`,
			)
			.all<{ id: string; displayName: string; isAdmin: number }>(),
	]);
	return {
		link,
		members: members.results.map((member) => ({ ...member, isAdmin: member.isAdmin === 1 })),
	};
}

const setLink = (db: D1Database): D1PreparedStatement =>
	db
		.prepare(
			`INSERT INTO group_link (id, token, created_at) VALUES (1, ?1, ?2)
			 ON CONFLICT (id) DO UPDATE SET token = ?1, created_at = ?2`,
		)
		.bind(newToken(), Date.now());

/** The former link stops working at once. Accounts already created are not affected. */
export async function replaceLink(db: D1Database): Promise<void> {
	await setLink(db).run();
}

/** A personal link that adds a passkey to an existing account. Replaces unused ones for the same person. */
export async function createRecovery(db: D1Database, userId: string): Promise<string> {
	const member = await db
		.prepare("SELECT display_name AS name FROM users WHERE id = ?")
		.bind(userId)
		.first<string>("name");
	if (member === null) {
		throw new AuthError("member_unknown");
	}
	const token = newToken();
	await db.batch([
		db.prepare("DELETE FROM invitations WHERE user_id = ?").bind(userId),
		db
			.prepare(
				"INSERT INTO invitations (token_hash, user_id, display_name, expires_at) VALUES (?, ?, ?, ?)",
			)
			.bind(await hashToken(token), userId, member, Date.now() + INVITATION_SECONDS * 1000),
	]);
	return token;
}

/**
 * Really deletes someone who is not an admin, with everything that lets them in. The group link is replaced,
 * because they know it.
 */
export async function removeMember(db: D1Database, userId: string): Promise<void> {
	const removable = "(SELECT id FROM users WHERE id = ? AND is_admin = 0)";
	const results = await db.batch([
		db.prepare(`DELETE FROM sessions WHERE user_id IN ${removable}`).bind(userId),
		db.prepare(`DELETE FROM passkeys WHERE user_id IN ${removable}`).bind(userId),
		db.prepare(`DELETE FROM invitations WHERE user_id IN ${removable}`).bind(userId),
		db.prepare("DELETE FROM users WHERE id = ? AND is_admin = 0").bind(userId),
	]);
	if (!results.at(-1)?.meta.changes) {
		throw new AuthError("member_unknown");
	}
	await setLink(db).run();
}
