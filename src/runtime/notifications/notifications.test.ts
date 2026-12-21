import { describe, expect, it } from 'vitest';
import { FakeClock } from '../../core/clock.js';
import { silentLogger } from '../../core/logger.js';
import { SettingsService } from '../../core/settings.js';
import type { Db } from '../../db/client.js';
import { createTestDb } from '../../testing/db.js';
import { notifications } from './schema.js';
import { FakeNotifier } from '../../testing/notifier.js';
import { NotificationService } from './service.js';

async function setup(existing?: Db, clock = new FakeClock('2026-12-21T05:00:00Z'), timeoutMs = 30_000) {
  const db = existing ?? (await createTestDb());
  const service = new NotificationService(db, clock, new SettingsService(db, clock), silentLogger, timeoutMs);
  const notifier = new FakeNotifier();
  service.attach(notifier);
  return { db, clock, service, notifier };
}

const msg = (dedupeKey: string) => ({ dedupeKey, kind: 'test', content: `hello ${dedupeKey}` });

describe('NotificationService', () => {
  it('a logical notification is delivered once even if enqueued twice', async () => {
    const { service, notifier } = await setup();
    expect(await service.enqueue(msg('a'))).toBe(true);
    expect(await service.enqueue(msg('a'))).toBe(false);
    await service.flush();
    await service.flush();
    expect(notifier.delivered).toHaveLength(1);
    expect((await service.get('a'))).toMatchObject({ status: 'sent', transportId: 'msg-1', attempts: 1 });
  });

  it('keeps messages pending until a transport is attached', async () => {
    const db = (await createTestDb());
    const clock = new FakeClock('2026-12-21T05:00:00Z');
    const service = new NotificationService(db, clock, new SettingsService(db, clock), silentLogger);
    await service.enqueue(msg('a'));
    expect(await service.flush()).toBe(0);
    const notifier = new FakeNotifier();
    service.attach(notifier);
    expect(await service.flush()).toBe(1);
  });

  it('retries with backoff after transport errors, then gives up', async () => {
    const { service, notifier, clock } = await setup();
    notifier.failNext = 1;
    await service.enqueue(msg('a'));
    await service.flush();
    expect((await service.get('a'))).toMatchObject({ status: 'pending', error: 'transport down' });
    await service.flush();
    expect(notifier.delivered).toHaveLength(0); // backoff
    clock.advance(30_000);
    await service.flush();
    expect((await service.get('a'))?.status).toBe('sent');

    notifier.failNext = 100;
    await service.enqueue(msg('b'));
    for (let i = 0; i < 8; i++) {
      await service.flush();
      clock.advance(3_600_000);
    }
    expect((await service.get('b'))).toMatchObject({ status: 'failed', attempts: 6 });
  });

  it('a delivery interrupted by a crash is retried after its lease, with the same idempotency key (no duplicate)', async () => {
    const db = await createTestDb();
    const first = await setup(db);
    await first.service.enqueue(msg('a'));
    await first.service.flush(); // delivered by the transport...
    // ...but the process died before marking the row sent: the row is still claimed (`sending`, lease running).
    await db.update(notifications).set({ status: 'sending', sentAt: null, nextAttemptAt: new Date(first.clock.now().getTime() + 120_000).toISOString() });

    const restarted = await setup(db, first.clock);
    restarted.service.attach(first.notifier); // same transport: Discord remembers nonces for a few minutes
    expect(await restarted.service.flush()).toBe(0); // the claim may still belong to a live process
    first.clock.advance(120_001);
    expect(await restarted.service.flush()).toBe(1);
    expect(first.notifier.delivered).toHaveLength(1);
    expect((await restarted.service.get('a'))?.status).toBe('sent');
  });

  it('two processes never deliver the same notification concurrently', async () => {
    const db = await createTestDb();
    const a = await setup(db);
    const b = await setup(db, a.clock);
    b.service.attach(a.notifier);
    await db.insert(notifications).values({ id: 'n1', dedupeKey: 'x', kind: 'test', content: 'x', status: 'pending', nextAttemptAt: a.clock.now().toISOString(), createdAt: a.clock.now().toISOString(), updatedAt: a.clock.now().toISOString() });
    const sent = await Promise.all([a.service.flush(), b.service.flush()]);
    expect(sent[0] + sent[1]).toBe(1);
    expect(a.notifier.delivered).toHaveLength(1);
  });

  it('a hung transport times out, does not block the queue, and is retried with the same key', async () => {
    const { service, notifier, clock } = await setup(undefined, undefined, 20);
    notifier.hang = true;
    await service.enqueue(msg('a'));
    await service.flush();
    expect((await service.get('a'))).toMatchObject({ status: 'pending', error: expect.stringContaining('timed out') });
    notifier.hang = false;
    clock.advance(30_000);
    expect(await service.flush()).toBe(1);
  });

  it('pause holds messages, resume or expiry delivers them', async () => {
    const { service, notifier, clock } = await setup();
    await service.pause(new Date(clock.now().getTime() + 3_600_000));
    await service.enqueue(msg('a'));
    await service.flush();
    expect(notifier.delivered).toHaveLength(0);
    clock.advance(3_600_000);
    await service.flush();
    expect(notifier.delivered).toHaveLength(1);

    await service.pause();
    await service.enqueue(msg('b'));
    await service.flush();
    expect(notifier.delivered).toHaveLength(1);
    await service.resume();
    await service.flush();
    expect(notifier.delivered).toHaveLength(2);
  });
});

describe('wiring', () => {
  it('the flush job is scheduled every minute', async () => {
    const { createTestKit } = await import('../../testing/kit.js');
    expect((await (await createTestKit()).scheduler.get('notifications.flush'))?.recurrence).toEqual({ kind: 'interval', minutes: 1 });
  });
});
