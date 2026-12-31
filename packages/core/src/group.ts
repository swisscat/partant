import { hashToken, INVITATION_SECONDS, newToken } from "./auth.ts";
import { AppError } from "./errors.ts";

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

/** Their own number, for the settings. */
export const getTwint = (db: D1Database, userId: string): Promise<string | null> =>
	db.prepare("SELECT twint FROM users WHERE id = ?").bind(userId).first<string>("twint");

export async function saveTwint(db: D1Database, userId: string, twint: string): Promise<void> {
	await db
		.prepare("UPDATE users SET twint = ? WHERE id = ?")
		.bind(twint || null, userId)
		.run();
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

/** A personal link that logs into an existing account, for admins. Replaces unused ones for the same person. */
export async function createRecovery(db: D1Database, userId: string): Promise<string> {
	const member = await db
		.prepare("SELECT display_name AS name FROM users WHERE id = ?")
		.bind(userId)
		.first<string>("name");
	if (member === null) {
		throw new AppError("member_unknown");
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
 * Really deletes someone who is not an admin, with everything that lets them in. The group link is replaced, because
 * they know it. Past orders keep their amounts, without the name. Someone still in a current order cannot leave: the
 * others count on them.
 */
export async function removeMember(db: D1Database, userId: string): Promise<void> {
	const state = await db
		.prepare(
			`SELECT is_admin AS isAdmin, EXISTS (
			   SELECT 1 FROM orders o LEFT JOIN participants p ON p.order_id = o.id
			   WHERE o.stage IN ('open', 'ordered', 'ready')
			     AND (o.starter_id = ?1 OR p.user_id = ?1 OR p.added_by = ?1)
			 ) AS isBusy FROM users WHERE id = ?1`,
		)
		.bind(userId)
		.first<{ isAdmin: number; isBusy: number }>();
	if (!state || state.isAdmin) {
		throw new AppError("member_unknown");
	}
	if (state.isBusy) {
		throw new AppError("member_busy");
	}
	// If they join an order in the meantime, its reference to them makes the whole deletion fail.
	await db.batch([
		...[
			"DELETE FROM sessions WHERE user_id = ?",
			// Left from when people logged in with passkeys. A later migration can remove the table.
			"DELETE FROM passkeys WHERE user_id = ?",
			"DELETE FROM invitations WHERE user_id = ?",
			"DELETE FROM idea_votes WHERE user_id = ?1 OR idea_id IN (SELECT id FROM ideas WHERE user_id = ?1)",
			"DELETE FROM ideas WHERE user_id = ?",
			`UPDATE orders SET starter_id = NULL, twint = '', pickup = ''
			 WHERE starter_id = ? AND stage IN ('done', 'cancelled')`,
			`UPDATE participants SET user_id = NULL, guest_name = 'Ancien membre'
			 WHERE user_id = ? AND order_id IN (SELECT id FROM orders WHERE stage IN ('done', 'cancelled'))`,
			`UPDATE participants SET added_by = NULL
			 WHERE added_by = ? AND order_id IN (SELECT id FROM orders WHERE stage IN ('done', 'cancelled'))`,
			"DELETE FROM users WHERE id = ?",
		].map((sql) => db.prepare(sql).bind(userId)),
		setLink(db),
	]);
}
