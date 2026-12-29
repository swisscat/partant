export * from "./auth.ts";
export * from "./group.ts";

/** Fails if the database cannot be reached. */
export async function checkDatabase(db: D1Database): Promise<void> {
	await db.prepare("SELECT 1").first();
}
