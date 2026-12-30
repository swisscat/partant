/** When the nightly backup last worked. Written by apps/worker/scripts/backup.mjs. */
export const getBackupTime = (db: D1Database): Promise<number | null> =>
	db.prepare("SELECT saved_at AS time FROM backups").first<number>("time");
