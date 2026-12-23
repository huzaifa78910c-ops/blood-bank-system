/**
 * Finds the MySQL command-line tools (mysqldump, mysql) used by the backup
 * and restore scripts. Order: MYSQL_BIN_DIR from server/.env, the PATH, then
 * the default Windows install folders (C:\Program Files\MySQL\MySQL Server 8.x\bin).
 */
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export function findTool(name: 'mysqldump' | 'mysql'): string {
  const exe = process.platform === 'win32' ? `${name}.exe` : name;
  const dir = process.env.MYSQL_BIN_DIR;
  if (dir && existsSync(path.join(dir, exe))) return path.join(dir, exe);
  const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', [name], { encoding: 'utf8' });
  if (which.status === 0 && which.stdout.trim()) return which.stdout.trim().split(/\r?\n/)[0]!;
  if (process.platform === 'win32') {
    for (const base of ['C:\\Program Files\\MySQL', 'C:\\Program Files (x86)\\MySQL']) {
      if (!existsSync(base)) continue;
      const servers = readdirSync(base).filter((d) => d.startsWith('MySQL Server')).sort().reverse();
      for (const s of servers) {
        const p = path.join(base, s, 'bin', exe);
        if (existsSync(p)) return p;
      }
    }
  }
  throw new Error(`Cannot find ${name}. Install MySQL Server 8 or set MYSQL_BIN_DIR in server/.env to its bin folder.`);
}
