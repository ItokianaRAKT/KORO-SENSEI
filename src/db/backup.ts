import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import type { Db } from './client.js';

/** Online, consistent backup (SQLite backup API). Keeps the `keep` most recent files. */
export async function backupDatabase(db: Db, dir: string, now: Date, keep = 14): Promise<string> {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `kuro-${now.toISOString().replace(/[:.]/g, '-')}.db`);
  await db.$client.backup(file);
  const old = readdirSync(dir)
    .filter((f) => /^kuro-.*\.db$/.test(f))
    .sort()
    .slice(0, -keep);
  for (const f of old) rmSync(join(dir, f));
  return file;
}

/**
 * Replaces the database with a backup. The bot must be stopped.
 * The current database is preserved next to it before being replaced.
 */
export function restoreDatabase(backupFile: string, dbPath: string, now: Date): { previous?: string } {
  const check = new Database(backupFile, { readonly: true });
  try {
    const result = check.pragma('integrity_check', { simple: true });
    if (result !== 'ok') throw new Error(`Backup failed integrity check: ${String(result)}`);
  } finally {
    check.close();
  }
  let previous: string | undefined;
  if (existsSync(dbPath)) {
    previous = `${dbPath}.before-restore-${now.toISOString().replace(/[:.]/g, '-')}`;
    const live = new Database(dbPath);
    live.pragma('wal_checkpoint(TRUNCATE)');
    live.close();
    copyFileSync(dbPath, previous);
  }
  mkdirSync(join(dbPath, '..'), { recursive: true });
  copyFileSync(backupFile, dbPath);
  for (const suffix of ['-wal', '-shm']) rmSync(dbPath + suffix, { force: true });
  return { previous };
}
