/**
 * NFR-06: restores a backup from the command line (the Backups page in the
 * web app does the same with buttons).
 *
 *   npm run restore -- latest
 *       Drill: restores the newest backup into a temporary database
 *       (bbms_tmp_check), compares every table's row count with the live
 *       database, then deletes the temporary database. Live data is not touched.
 *   npm run restore -- <file.sql.gz>
 *       Same drill with a chosen file (name in server/backups, or a path).
 *   npm run restore -- <file.sql.gz|latest> --into bbms --yes
 *       Disaster recovery: replaces the LIVE database. Stop the app first.
 *
 * Prints how long the restore took (the SRS allows 4 hours).
 */
import { copyFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { env } from '../src/config/env.js';
import { BACKUP_DIR, DRILL_DATABASE, checkIntegrity, listBackups, restoreDrill, restoreInto } from '../src/modules/backups/backup.core.js';

export { DRILL_DATABASE };

/** Backup file name inside BACKUP_DIR. A file elsewhere is copied in first. */
export function pickBackup(arg: string | undefined): string {
  if (!arg || arg === 'latest') {
    const newest = listBackups()[0];
    if (!newest) throw new Error(`No backups in ${BACKUP_DIR}. Run npm run backup first.`);
    return newest.file;
  }
  const base = path.basename(arg);
  if (existsSync(path.join(BACKUP_DIR, base))) return base;
  const abs = path.resolve(arg);
  if (!existsSync(abs)) throw new Error(`File not found: ${arg}`);
  copyFileSync(abs, path.join(BACKUP_DIR, base));
  return base;
}

async function main() {
  const args = process.argv.slice(2);
  const into = args.includes('--into') ? args[args.indexOf('--into') + 1]! : DRILL_DATABASE;
  const name = pickBackup(args.find((a) => !a.startsWith('--') && a !== into));
  const drill = into === DRILL_DATABASE;
  if (!drill && into !== env.DB_NAME) {
    console.error(`--into must be the app's database "${env.DB_NAME}".`);
    process.exit(1);
  }
  if (!drill && !args.includes('--yes')) {
    console.error(`This would REPLACE every table in "${into}" with ${name}.\nStop the app, then run again with --yes to confirm.`);
    process.exit(1);
  }
  const integrity = await checkIntegrity(name);
  if (!integrity.ok) throw new Error(integrity.message);
  if (drill) {
    console.log(`Checking ${name} in a temporary copy ... (${integrity.message})`);
    const { seconds, restored, live } = await restoreDrill(name);
    console.log(`Restore finished in ${seconds} s (limit 4 hours). The temporary copy has been deleted.`);
    let changed = 0;
    for (const [t, n] of Object.entries(restored)) {
      const now = live[t] ?? 0;
      if (now !== n) changed++;
      console.log(`  ${t.padEnd(28)} backup ${String(n).padStart(8)}   live now ${String(now).padStart(8)}`);
    }
    console.log(
      changed === 0
        ? 'Drill OK: the backup matches the live database row for row in every table.'
        : `Drill OK: the backup restored. ${changed} table(s) changed since the backup was taken (normal while the app is in use).`,
    );
  } else {
    console.log(`Restoring ${name} into "${into}" ... (${integrity.message})`);
    const seconds = await restoreInto(name, into);
    console.log(`Restore finished in ${seconds} s (limit 4 hours).`);
    console.log('Start the app again with npm start. A backup from an older version of the app (with different tables) will not work with this version.');
  }
}

if (process.argv[1] && path.basename(process.argv[1]).startsWith('restore')) {
  main()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(`Restore FAILED: ${(err as Error).message}`);
      process.exit(1);
    });
}
