import { describe, expect, it } from 'vitest';
import { FakeClock } from '../../core/clock.js';
import { silentLogger } from '../../core/logger.js';
import { SettingsService } from '../../core/settings.js';
import { createTestDb } from '../../testing/db.js';
import { FakeNotifier } from '../../testing/notifier.js';
import { NotificationService } from './service.js';

function setup(db = createTestDb(), clock = new FakeClock('2026-12-21T05:00:00Z'), timeoutMs = 30_000) {
  const service = new NotificationService(db, clock, new SettingsService(db, clock), silentLogger, timeoutMs);
  const notifier = new FakeNotifier();
  service.attach(notifier);
  return { db, clock, service, notifier };
}

const msg = (dedupeKey: string) => ({ dedupeKey, kind: 'test', content: `hello ${dedupeKey}` });

describe('NotificationService', () => {
  it('a logical notification is delivered once even if enqueued twice', async () => {
    const { service, notifier } = setup();
    expect(service.enqueue(msg('a'))).toBe(true);
    expect(service.enqueue(msg('a'))).toBe(false);
    await service.flush();
    await service.flush();
    expect(notifier.delivered).toHaveLength(1);
    expect(service.get('a')).toMatchObject({ status: 'sent', transportId: 'msg-1', attempts: 1 });
  });

  it('keeps messages pending until a transport is attached', async () => {
    const db = createTestDb();
    const clock = new FakeClock('2026-12-21T05:00:00Z');
    const service = new NotificationService(db, clock, new SettingsService(db, clock), silentLogger);
    service.enqueue(msg('a'));
    expect(await service.flush()).toBe(0);
    const notifier = new FakeNotifier();
    service.attach(notifier);
    expect(await service.flush()).toBe(1);
  });

  it('retries with backoff after transport errors, then gives up', async () => {
    const { service, notifier, clock } = setup();
    notifier.failNext = 1;
    service.enqueue(msg('a'));
    await service.flush();
    expect(service.get('a')).toMatchObject({ status: 'pending', error: 'transport down' });
    await service.flush();
    expect(notifier.delivered).toHaveLength(0); // backoff
    clock.advance(30_000);
    await service.flush();
    expect(service.get('a')?.status).toBe('sent');

    notifier.failNext = 100;
    service.enqueue(msg('b'));
    for (let i = 0; i < 8; i++) {
      await service.flush();
      clock.advance(3_600_000);
    }
    expect(service.get('b')).toMatchObject({ status: 'failed', attempts: 6 });
  });

  it('after a crash during delivery, the retry reuses the idempotency key (no duplicate)', async () => {
    const db = createTestDb();
    const first = setup(db);
    first.service.enqueue(msg('a'));
    await first.service.flush(); // delivered by the transport...
    // ...but simulate the process dying before the row was marked sent:
    db.$client.prepare("update notifications set status='sending', sent_at=null").run();

    const restarted = setup(db, first.clock);
    // Same transport (Discord remembers nonces for a few minutes).
    restarted.service.attach(first.notifier);
    expect(restarted.service.recoverInterrupted()).toBe(1);
    await restarted.service.flush();
    expect(first.notifier.delivered).toHaveLength(1);
    expect(restarted.service.get('a')?.status).toBe('sent');
  });

  it('a hung transport times out, does not block the queue, and is retried with the same key', async () => {
    const { service, notifier, clock } = setup(undefined, undefined, 20);
    notifier.hang = true;
    service.enqueue(msg('a'));
    expect(service.get('a')?.status).toBe('sending');
    await service.flush();
    expect(service.get('a')).toMatchObject({ status: 'pending', error: expect.stringContaining('timed out') });
    notifier.hang = false;
    clock.advance(30_000);
    expect(await service.flush()).toBe(1);
  });

  it('pause holds messages, resume or expiry delivers them', async () => {
    const { service, notifier, clock } = setup();
    service.pause(new Date(clock.now().getTime() + 3_600_000));
    service.enqueue(msg('a'));
    await service.flush();
    expect(notifier.delivered).toHaveLength(0);
    clock.advance(3_600_000);
    await service.flush();
    expect(notifier.delivered).toHaveLength(1);

    service.pause();
    service.enqueue(msg('b'));
    await service.flush();
    expect(notifier.delivered).toHaveLength(1);
    service.resume();
    await service.flush();
    expect(notifier.delivered).toHaveLength(2);
  });
});

describe('wiring', () => {
  it('the flush job is scheduled every minute', async () => {
    const { createTestKit } = await import('../../testing/kit.js');
    expect(createTestKit().scheduler.get('notifications.flush')?.recurrence).toEqual({ kind: 'interval', minutes: 1 });
  });
});
