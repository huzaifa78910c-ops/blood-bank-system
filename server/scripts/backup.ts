/**
 * NFR-06: backs up the database from the command line.
 *
 *   npm run backup              (from the project folder)
 *
 * The API server also takes an automatic backup every day (Settings >
 * Automatic backup time) and the System Administrator can take, check,
 * download and restore backups on the Backups page. This script is the same
 * engine (src/modules/backups/backup.core.ts), for use without the web app or
 * from Windows Task Scheduler (ops/windows/install-tasks.ps1).
 *
 * Writes server/backups/<db>-<date>-<time>.sql.gz plus a .json manifest with a
 * SHA-256 checksum, then deletes backups older than the retention setting
 * (the newest 3 are always kept). Exit code 0 = success (also in backups/backup.log).
 */
import path from 'node:path';
import { db } from '../src/db/knex.js';
import { getNumberSetting } from '../src/lib/settings.js';
import { BACKUP_DIR, applyRetention, createBackup, logLine } from '../src/modules/backups/backup.core.js';

export { BACKUP_DIR };

async function keepDays(): Promise<number> {
  if (process.env.BACKUP_KEEP_DAYS) return Number(process.env.BACKUP_KEEP_DAYS);
  try {
    return await getNumberSetting('backup_keep_days');
  } catch {
    return 14;
  }
}

async function main() {
  const m = await createBackup({ kind: 'command-line' });
  console.log(`Backup saved: ${path.join(BACKUP_DIR, m.file)} (${Math.round(m.sizeBytes / 1024)} KB)`);
  applyRetention(await keepDays());
}

if (process.argv[1] && path.basename(process.argv[1]).startsWith('backup')) {
  main()
    .then(() => db.destroy())
    .then(() => process.exit(0))
    .catch((err) => {
      logLine(`FAILED command-line backup: ${(err as Error).message}`);
      console.error(`Backup FAILED: ${(err as Error).message}`);
      process.exit(1);
    });
}
