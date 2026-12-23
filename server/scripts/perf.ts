/**
 * NFR-01 in one command, without a second permanent database:
 *
 *   npm run perf -w server                    (default: 100 users for 60 seconds)
 *   npm run perf -w server -- --users 50 --seconds 30
 *
 * 1. creates the temporary database bbms_tmp_perf (empty)
 * 2. builds the tables and fills them with load-test data (scripts/perf-seed.ts)
 * 3. starts a second copy of the API on port 4100 that uses only that database
 * 4. runs the 100-user load test against it (scripts/loadtest.ts)
 * 5. stops that copy and DELETES bbms_tmp_perf, even when a step fails
 *
 * The real database (bbms) and the normal app on port 4000 are not touched;
 * the app can keep running while this runs. The result is saved in
 * server/perf-results.json.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scratchDatabaseName, SERVER_ROOT } from '../src/config/env.js';
import { createScratchDatabase, dropScratchDatabase } from '../src/lib/scratchDb.js';

const PERF_DB = scratchDatabaseName('perf');
const PORT = 4100;
const backupDir = mkdtempSync(path.join(os.tmpdir(), 'bbms-perf-'));
// The second copy uses only the temporary database. Its automatic backups go to a
// throw-away folder so they never mix with (or delete) the real backups.
const childEnv = { ...process.env, DB_NAME: PERF_DB, PORT: String(PORT), BACKUP_DIR: backupDir, NODE_ENV: 'development' };

function run(script: string, args: string[] = []): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx', script, ...args], { cwd: SERVER_ROOT, env: childEnv, stdio: 'inherit' });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${script} ${args.join(' ')} exited with code ${code}`))));
  });
}

async function waitForServer(server: ChildProcess) {
  for (let i = 0; i < 120; i++) {
    if (server.exitCode !== null) throw new Error('The load-test copy of the server stopped while starting.');
    try {
      const res = await fetch(`http://localhost:${PORT}/api/health`);
      if (res.ok) return;
    } catch {
      /* not listening yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`The load-test copy of the server did not start on port ${PORT}.`);
}

async function main() {
  const passThrough = process.argv.slice(2);
  let server: ChildProcess | undefined;
  console.log(`Creating temporary database ${PERF_DB} ...`);
  await createScratchDatabase(PERF_DB);
  try {
    await run('src/db/cli.ts', ['migrate']);
    await run('src/db/cli.ts', ['seed']);
    await run('scripts/perf-seed.ts');
    console.log(`Starting a load-test copy of the API on port ${PORT} ...`);
    server = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], { cwd: SERVER_ROOT, env: childEnv, stdio: ['ignore', 'ignore', 'inherit'] });
    await waitForServer(server);
    await run('scripts/loadtest.ts', ['--url', `http://localhost:${PORT}`, ...passThrough]);
  } finally {
    if (server && server.exitCode === null) {
      const stopped = new Promise((r) => server!.once('close', r));
      server.kill();
      await stopped;
    }
    await dropScratchDatabase(PERF_DB);
    rmSync(backupDir, { recursive: true, force: true });
    console.log(`Temporary database ${PERF_DB} deleted. Only your real database is left.`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(`Load test FAILED: ${(err as Error).message}`);
    process.exit(1);
  });
