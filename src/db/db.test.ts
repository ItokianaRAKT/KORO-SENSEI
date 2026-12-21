import { mkdtempSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FakeClock } from '../core/clock.js';
import { SettingsService } from '../core/settings.js';
import { createTestDb } from '../testing/db.js';
import { backupDatabase, restoreDatabase } from './backup.js';
import { openDatabase } from './client.js';

describe('database', () => {
  it('migrates a blank database and is idempotent on reopen', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kuro-'));
    const path = join(dir, 'k.db');
    openDatabase(path).$client.close();
    const db = openDatabase(path);
    const tables = db.$client.prepare("select name from sqlite_master where type='table'").all();
    expect(tables).toContainEqual({ name: 'settings' });
    db.$client.close();
  });

  it('settings round-trip JSON values', () => {
    const s = new SettingsService(createTestDb(), new FakeClock('2026-01-01'));
    expect(s.get('x', 1)).toBe(1);
    s.set('x', { a: [1, 2] });
    s.set('x', { a: [3] });
    expect(s.get('x', null)).toEqual({ a: [3] });
  });

  it('backs up, prunes and restores while keeping the previous database', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'kuro-'));
    const path = join(dir, 'k.db');
    const db = openDatabase(path);
    const settings = new SettingsService(db, new FakeClock('2026-01-01'));
    settings.set('v', 'before');
    const backups = join(dir, 'b');
    const file = await backupDatabase(db, backups, new Date('2026-01-01T00:00:00Z'), 2);
    await backupDatabase(db, backups, new Date('2026-01-02T00:00:00Z'), 2);
    await backupDatabase(db, backups, new Date('2026-01-03T00:00:00Z'), 2);
    expect(readdirSync(backups)).toHaveLength(2);
    settings.set('v', 'after');
    db.$client.close();

    const kept = join(backups, readdirSync(backups).sort()[0] as string);
    expect(existsSync(file)).toBe(false); // pruned
    const { previous } = restoreDatabase(kept, path, new Date('2026-01-04T00:00:00Z'));
    expect(previous && existsSync(previous)).toBe(true);
    const restored = openDatabase(path);
    expect(new SettingsService(restored, new FakeClock('2026-01-01')).get('v', '')).toBe('before');
    restored.$client.close();
  });
});
