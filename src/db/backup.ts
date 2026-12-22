import { execFile } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const isPostgresUrl = (url: string) => /^postgres(ql)?:\/\//.test(url);

function assertPostgres(url: string): void {
  if (!isPostgresUrl(url))
    throw new Error('Backups use pg_dump/pg_restore and need DATABASE_URL=postgres://… (PGlite is for development only).');
}

/** Consistent online backup (`pg_dump` custom format). Keeps the `keep` most recent files. Requires the PostgreSQL client tools. */
export async function backupDatabase(url: string, dir: string, now: Date, keep = 14): Promise<string> {
  assertPostgres(url);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `koro-${now.toISOString().replace(/[:.]/g, '-')}.dump`);
  await run('pg_dump', ['--format=custom', '--no-owner', '--no-privileges', `--file=${file}`, `--dbname=${url}`]);
  const old = readdirSync(dir)
    .filter((f) => /^koro-.*\.dump$/.test(f))
    .sort()
    .slice(0, -keep);
  for (const f of old) rmSync(join(dir, f));
  return file;
}

/** Replaces the database content with a backup, in one transaction (all or nothing). Stop the bot first. */
export async function restoreDatabase(url: string, file: string): Promise<void> {
  assertPostgres(url);
  await run('pg_restore', ['--clean', '--if-exists', '--no-owner', '--no-privileges', '--single-transaction', '--exit-on-error', `--dbname=${url}`, file]);
}
