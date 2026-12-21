import { PGlite } from '@electric-sql/pglite';
import { onTestFinished } from 'vitest';
import { openPglite, type Database, type Db } from '../db/client.js';

let template: Promise<PGlite> | undefined;

const clone = async (source: PGlite) => (await source.clone()) as PGlite;

/** Fresh migrated database per call: a clone of a per-worker migrated template (fast), closed after the test. */
export async function createTestDatabase(): Promise<Database> {
  template ??= (async () => {
    const t = new PGlite();
    await openPglite(t);
    return t;
  })();
  const database = await openPglite(await clone(await template), { migrate: false });
  try {
    onTestFinished(() => database.close());
  } catch {
    // called outside a running test: the caller closes it
  }
  return database;
}

export const createTestDb = async (): Promise<Db> => (await createTestDatabase()).db;
