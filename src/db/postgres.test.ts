import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestKit } from '../testing/kit.js';
import { backupDatabase, restoreDatabase } from './backup.js';
import { openDatabase, type Database } from './client.js';

/**
 * Same code against a real PostgreSQL server (production driver, node-postgres) instead of PGlite.
 * Runs only when TEST_DATABASE_URL points to a disposable database: it drops and recreates its schemas.
 */
const url = process.env.TEST_DATABASE_URL;

describe.runIf(url)('PostgreSQL server (TEST_DATABASE_URL)', () => {
  let database: Database;

  beforeAll(async () => {
    const reset = await openDatabase(url as string, { migrate: false });
    await reset.db.execute(sql`drop schema if exists drizzle cascade`);
    await reset.db.execute(sql`drop schema public cascade`);
    await reset.db.execute(sql`create schema public`);
    await reset.close();
    // Two processes starting at once: migrations are serialised by an advisory lock.
    const [a, b] = await Promise.all([openDatabase(url as string), openDatabase(url as string)]);
    await b.close();
    database = a;
  });
  afterAll(() => database.close());

  it('runs the services end to end: reminder → job → notification, accent-insensitive search, single claim', async () => {
    const k = await createTestKit('2026-12-21T05:00:00Z', {}, database.db);
    await k.reminders.create({ message: 'Appeler maman', at: k.tz.atLocal('2026-12-21', 9) });
    await k.advance(3_600_000);
    expect(k.notifier.delivered.map((d) => d.content)).toEqual(['⏰ **Rappel** : Appeler maman']);

    await k.knowledge.add({ type: 'concept', title: 'Élève modèle', body: 'Révisions régulières' });
    expect((await k.knowledge.search('eleve revisions')).map((i) => i.title)).toEqual(['Élève modèle']);

    const other = await createTestKit('2026-12-21T06:00:00Z', {}, database.db);
    await k.scheduler.schedule({ type: 'notifications.flush', runAt: k.clock.now(), dedupeKey: 'pg-once' });
    await Promise.all([k.scheduler.tick(), other.scheduler.tick()]);
    expect((await k.scheduler.history('pg-once')).length).toBe(1);
    expect([await k.inbox.claim('discord:1'), await other.inbox.claim('discord:1')]).toEqual([true, false]);
  });

  it('backs up with pg_dump and restores with pg_restore', async () => {
    const k = await createTestKit('2026-12-21T05:00:00Z', {}, database.db);
    await k.settings.set('probe', 'before');
    const dir = mkdtempSync(join(tmpdir(), 'kuro-backup-'));
    const file = await backupDatabase(url as string, dir, new Date('2026-12-21T00:00:00Z'));
    await k.settings.set('probe', 'after');
    await database.close();
    await restoreDatabase(url as string, file);
    database = await openDatabase(url as string);
    const restored = await createTestKit('2026-12-21T05:00:00Z', {}, database.db);
    expect(await restored.settings.get('probe', '')).toBe('before');
  });
});
