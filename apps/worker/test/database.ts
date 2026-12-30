import { env } from "cloudflare:workers";
import init from "../../../packages/db/migrations/0001_init.sql?raw";
import login from "../../../packages/db/migrations/0002_login.sql?raw";
import minimum from "../../../packages/db/migrations/0005_minimum.sql?raw";
import shopSetup from "../../../packages/db/migrations/0004_shop_setup.sql?raw";
import orders from "../../../packages/db/migrations/0003_orders.sql?raw";

const TABLES = [
	"backups",
	"idea_votes",
	"ideas",
	"lines",
	"participants",
	"orders",
	"products",
	"shops",
	"sessions",
	"passkeys",
	"group_link",
	"invitations",
	"auth_challenges",
	"users",
];

export async function resetDatabase(): Promise<void> {
	await env.DB.batch(TABLES.map((table) => env.DB.prepare(`DROP TABLE IF EXISTS ${table}`)));
	const statements = [init, login, orders, shopSetup, minimum]
		.join("\n")
		.replaceAll(/^--.*$/gm, "")
		.split(";")
		.map((sql) => sql.trim())
		.filter(Boolean);
	await env.DB.batch(statements.map((sql) => env.DB.prepare(sql)));
}
