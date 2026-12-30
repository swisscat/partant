// Saves an encrypted copy of the database in R2, then proves it can be restored: the stored file is
// read back, decrypted and loaded into an empty database, whose contents must be identical.
// Called by .github/workflows/backup.yml. Needs BACKUP_PASSPHRASE. Extra arguments go to cf (--local).
// Logs only table names and counts, never anyone's data.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const DATABASE = "c2fe9b0c-14a0-4d32-8456-ea6257174d64";
const BUCKET = ["--bucket-name", "partant-backups", "--cf-r2-jurisdiction", "eu"];
const extra = process.argv.slice(2);
const passphrase = process.env.BACKUP_PASSPHRASE ?? "";
if (passphrase.length < 20 || /[\r\n]/.test(passphrase)) {
	process.stderr.write(
		"BACKUP_PASSPHRASE must be one line of 20 characters or more. See infra/README.md.\n",
	);
	process.exit(1);
}

const run = (command, args, options) =>
	execFileSync(command, args, {
		maxBuffer: 2 ** 29,
		stdio: ["pipe", "pipe", "inherit"],
		...options,
	});

const quoteName = (name) => `"${name.replaceAll('"', '""')}"`;

function literal(value) {
	if (value === null) {
		return "NULL";
	}
	if (typeof value === "number") {
		return String(value);
	}
	if (typeof value === "string") {
		return `'${value.replaceAll("'", "''")}'`;
	}
	// Binary data: an array of bytes from D1, a Uint8Array from node:sqlite.
	return `X'${Buffer.from(value).toString("hex")}'`;
}

/** `query` runs several SELECTs at one point in time and returns the rows of each, as arrays. */
function dump(query) {
	const [schema] = query([
		String.raw`SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL
		 AND name NOT LIKE 'sqlite\_%' ESCAPE '\' AND name NOT LIKE '\_cf\_%' ESCAPE '\'
		 ORDER BY type = 'table' DESC, name`,
	]);
	const tables = schema.filter(([type]) => type === "table").map(([, name]) => name);
	const contents = query(tables.map((name) => `SELECT * FROM ${quoteName(name)} ORDER BY rowid`));
	const create = (wanted) =>
		schema.filter(([type]) => (type === "table") === wanted).map(([, , sql]) => `${sql};`);
	const sql = [
		"PRAGMA defer_foreign_keys = true;",
		...create(true),
		...tables.flatMap((name, index) =>
			contents[index].map(
				(row) => `INSERT INTO ${quoteName(name)} VALUES (${row.map(literal).join(", ")});`,
			),
		),
		...create(false),
		"",
	].join("\n");
	return { sql, counts: tables.map((name, index) => `${name} ${contents[index].length}`) };
}

const fromD1 = (statements) =>
	JSON.parse(
		run("cf", [
			"d1",
			"raw",
			DATABASE,
			"--body",
			JSON.stringify({ batch: statements.map((sql) => ({ sql })) }),
			...extra,
		]).toString(),
	).map(({ results }) => results.rows);

const folder = mkdtempSync(join(tmpdir(), "backup-"));
try {
	// The passphrase goes through standard input, so it never shows in a list of processes.
	const gpg = (args) =>
		run(
			"gpg",
			["--batch", "--quiet", "--pinentry-mode", "loopback", "--passphrase-fd", "0", ...args],
			{
				input: passphrase,
				env: { ...process.env, GNUPGHOME: folder },
			},
		);
	const plain = join(folder, "database.sql");
	const encrypted = join(folder, "database.sql.gpg");
	const stored = join(folder, "stored.sql.gpg");

	const { sql, counts } = dump(fromD1);
	if (!counts.some((count) => count.startsWith("users "))) {
		throw new Error("The database has no users table: nothing was saved");
	}
	writeFileSync(plain, sql, { mode: 0o600 });
	gpg(["--symmetric", "--cipher-algo", "AES256", "--output", encrypted, plain]);

	const key = `database/${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}Z.sql.gpg`;
	run("cf", ["r2", "objects", "put", key, ...BUCKET, "--file", encrypted, ...extra]);
	writeFileSync(stored, run("cf", ["r2", "objects", "get", key, ...BUCKET, ...extra]));

	const restored = new DatabaseSync(":memory:");
	restored.exec(`BEGIN;\n${gpg(["--decrypt", stored]).toString()}COMMIT;`);
	const again = dump((statements) =>
		statements.map((statement) => {
			const prepared = restored.prepare(statement);
			prepared.setReturnArrays(true);
			return prepared.all();
		}),
	);
	if (again.sql !== sql || restored.prepare("PRAGMA foreign_key_check").all().length > 0) {
		throw new Error(`${key} was stored, but restoring it does not give the same database`);
	}
	// The app warns admins when this gets old: GitHub can stop a scheduled workflow without a word.
	fromD1(["UPDATE backups SET saved_at = unixepoch() * 1000"]);
	process.stdout.write(
		`Saved ${key} and restored it into an empty database.\nRows: ${counts.join(", ")}\n`,
	);
} finally {
	rmSync(folder, { recursive: true });
}
