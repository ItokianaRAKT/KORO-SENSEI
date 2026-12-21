import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { migrate as migratePg } from 'drizzle-orm/node-postgres/migrator';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import pg from 'pg';
import * as schema from './schema.js';

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface Database {
  db: Db;
  /** `postgres` in production; `pglite` (embedded Postgres) for local development and tests only. */
  driver: 'postgres' | 'pglite';
  close(): Promise<void>;
}

export const migrationsFolder = fileURLToPath(new URL('../../drizzle', import.meta.url));
/** Serialises migrations when two instances start at once (e.g. during a redeploy). */
const MIGRATION_LOCK = 7_402_211;

/**
 * Opens the database from `DATABASE_URL`:
 * - `postgres://…` / `postgresql://…` → PostgreSQL (production);
 * - `pglite:memory` or `pglite:<directory>` → embedded PGlite (development, tests).
 */
export async function openDatabase(url: string, options: { migrate?: boolean } = {}): Promise<Database> {
  if (/^postgres(ql)?:\/\//.test(url)) {
    const pool = new pg.Pool({ connectionString: url, max: 5 });
    if (options.migrate !== false) {
      const client = await pool.connect();
      try {
        await client.query('select pg_advisory_lock($1)', [MIGRATION_LOCK]);
        await migratePg(drizzlePg(client), { migrationsFolder });
      } finally {
        await client.query('select pg_advisory_unlock($1)', [MIGRATION_LOCK]).catch(() => undefined);
        client.release();
      }
    }
    return { db: ambient(drizzlePg(pool, { schema }) as unknown as Db), driver: 'postgres', close: () => pool.end() };
  }
  const target = url.match(/^pglite:(.+)$/)?.[1];
  if (!target) throw new Error('DATABASE_URL must start with postgres://, postgresql:// or pglite:');
  if (target !== 'memory') mkdirSync(target, { recursive: true });
  return openPglite(target === 'memory' ? new PGlite() : new PGlite(target), options);
}

export async function openPglite(client: PGlite, options: { migrate?: boolean } = {}): Promise<Database> {
  const db = drizzlePglite(client, { schema });
  if (options.migrate !== false) await migratePglite(db, { migrationsFolder });
  return { db: ambient(db as unknown as Db), driver: 'pglite', close: () => client.close() };
}

/** Open transaction per database, for the current async context. */
const current = new AsyncLocalStorage<ReadonlyMap<Db, Db>>();

/**
 * Ambient transactions: inside `db.transaction(fn)`, every query made through this `db` (including from other
 * services called by `fn`) joins the transaction; a nested `transaction` becomes a savepoint.
 */
function ambient(root: Db): Db {
  const open = () => current.getStore()?.get(root);
  const transaction: Db['transaction'] = (fn, config) =>
    (open() ?? root).transaction(
      (tx) => current.run(new Map(current.getStore()).set(root, tx as unknown as Db), () => fn(tx)),
      config,
    );
  return new Proxy(root, {
    get(target, prop) {
      if (prop === 'transaction') return transaction;
      const db = open() ?? target;
      const value: unknown = Reflect.get(db, prop, db);
      return typeof value === 'function' ? value.bind(db) : value;
    },
  });
}

/**
 * Runs `fn` outside any open transaction. Background work started during a transaction (timers, fire-and-forget
 * flushes) must use it: otherwise it would inherit a transaction that may be closed by the time it runs.
 */
export const detached = <T>(fn: () => T): T => current.exit(fn);

/** First row of a query result (`undefined` when empty): `await db.select()….then(first)`. */
export const first = <T>(rows: T[]): T | undefined => rows[0];
