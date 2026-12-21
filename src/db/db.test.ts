import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { FakeClock } from '../core/clock.js';
import { SettingsService } from '../core/settings.js';
import { ACCENTS, foldText, PLAIN } from '../modules/knowledge/search.js';
import { createTestDb } from '../testing/db.js';
import { detached, migrationsFolder, openPglite } from './client.js';
import { settings } from './core-schema.js';

describe('database', () => {
  it('migrates a blank database and is idempotent when migrated again', async () => {
    const client = new PGlite();
    await openPglite(client);
    const again = await openPglite(client); // second run: no pending migration, no error
    const tables = (await again.db.execute(sql`select table_name from information_schema.tables where table_schema = 'public'`)) as unknown as {
      rows: { table_name: string }[];
    };
    expect(tables.rows.map((r) => r.table_name)).toEqual(expect.arrayContaining(['settings', 'jobs', 'job_runs', 'notifications', 'processed_events']));
    await again.close();
  });

  it('settings round-trip JSON values', async () => {
    const s = new SettingsService(await createTestDb(), new FakeClock('2026-01-01'));
    expect(await s.get('x', 1)).toBe(1);
    await s.set('x', { a: [1, 2] });
    await s.set('x', { a: [3] });
    expect(await s.get('x', null)).toEqual({ a: [3] });
  });

  it('ambient transactions: queries of nested calls join the transaction and roll back with it', async () => {
    const db = await createTestDb();
    const s = new SettingsService(db, new FakeClock('2026-01-01'));
    await expect(
      db.transaction(async () => {
        await s.set('a', 1); // through `db`, not `tx`: still inside the transaction
        await db.transaction(async () => s.set('b', 2)); // savepoint
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await db.select().from(settings)).toEqual([]);
    await db.transaction(async () => s.set('a', 1));
    expect(await s.get('a', 0)).toBe(1);
  });

  it('accent folding is identical in the search migration and in queries', () => {
    const migration = readFileSync(join(migrationsFolder, '0001_knowledge_search.sql'), 'utf8');
    expect(migration.split(`'${ACCENTS}', '${PLAIN}'`)).toHaveLength(3); // title and body
    expect(foldText('Élève Ñandú Œuvre')).toBe('eleve nandu ouvre');
  });
});

describe('detached', () => {
  it('background work started inside a transaction does not inherit it', async () => {
    const db = await createTestDb();
    const s = new SettingsService(db, new FakeClock('2026-01-01'));
    let background: Promise<void> | undefined;
    await db.transaction(async () => {
      await s.set('in-tx', 1);
      background = detached(async () => {
        await new Promise((r) => setTimeout(r, 20)); // runs after the commit
        await s.set('later', 2);
      });
    });
    await background;
    expect(await s.get('later', 0)).toBe(2);
  });
});
