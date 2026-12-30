export * from "./auth.ts";
export * from "./backup.ts";
export * from "./errors.ts";
export * from "./group.ts";
export * from "./order-math.ts";
export * from "./orders.ts";
export * from "./shops.ts";
export * from "./text.ts";

/** Fails if the database cannot be reached. */
export async function checkDatabase(db: D1Database): Promise<void> {
	await db.prepare("SELECT 1").first();
}
