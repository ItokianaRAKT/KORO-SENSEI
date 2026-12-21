import { describe, expect, it } from 'vitest';
import { FakeClock, systemClock } from '../../core/clock.js';
import { silentLogger } from '../../core/logger.js';
import { TimeZone } from '../../core/time.js';
import type { Db } from '../../db/client.js';
import { createTestDb } from '../../testing/db.js';
import { nextOccurrence } from './recurrence.js';
import { Scheduler } from './scheduler.js';
import { jobs } from './schema.js';

const tz = new TimeZone('Indian/Antananarivo');
const local = (d: Date) => tz.local(d).toFormat('yyyy-MM-dd HH:mm');

function setup(start = '2026-12-21T03:30:00Z' /* 06:30 local */, db: Db = createTestDb()) {
  const clock = new FakeClock(start);
  const s = new Scheduler(db, clock, tz, silentLogger);
  const runs: { at: string; late: number; payload: unknown }[] = [];
  s.register('probe', (ctx) => void runs.push({ at: local(ctx.now), late: ctx.lateByMs, payload: ctx.payload }));
  return { db, clock, s, runs };
}

describe('recurrence', () => {
  it('hourly window yields exactly 07:00..23:00 local', () => {
    const r = { kind: 'hourly', fromHour: 7, toHour: 23, minute: 0 } as const;
    let at = tz.atLocal('2026-12-21', 0);
    const hours: number[] = [];
    for (let i = 0; i < 18; i++) {
      at = nextOccurrence(r, at, tz);
      hours.push(tz.localHour(at));
    }
    expect(hours).toEqual([...Array.from({ length: 17 }, (_, i) => i + 7), 7]);
  });

  it('weekly picks the next matching weekday', () => {
    const r = { kind: 'weekly' as const, weekdays: [7], hour: 18, minute: 0 }; // Sundays
    expect(local(nextOccurrence(r, tz.atLocal('2026-12-21', 9), tz))).toBe('2026-12-27 18:00');
  });

  it('daily at an exact boundary moves to the next day', () => {
    const r = { kind: 'daily', hour: 7, minute: 0 } as const;
    expect(local(nextOccurrence(r, tz.atLocal('2026-12-21', 7), tz))).toBe('2026-12-22 07:00');
  });
});

describe('Scheduler', () => {
  it('runs a one-shot job only when due, exactly once', async () => {
    const { s, clock, runs } = setup();
    const job = s.schedule({ type: 'probe', runAt: tz.atLocal('2026-12-21', 7), payload: { a: 1 } });
    await s.tick();
    expect(runs).toHaveLength(0);
    clock.set(tz.atLocal('2026-12-21', 7));
    await Promise.all([s.tick(), s.tick()]);
    await s.tick();
    expect(runs).toEqual([{ at: '2026-12-21 07:00', late: 0, payload: { a: 1 } }]);
    expect(s.get(job.id)?.status).toBe('done');
  });

  it('dedupe key keeps a single logical job', async () => {
    const { s, clock, runs } = setup();
    const a = s.schedule({ type: 'probe', runAt: clock.now(), dedupeKey: 'k' });
    const b = s.schedule({ type: 'probe', runAt: clock.now(), dedupeKey: 'k' });
    expect(b.id).toBe(a.id);
    await s.tick();
    expect(runs).toHaveLength(1);
  });

  it('runs the hourly monitoring rhythm 07:00-23:00 over a whole day', async () => {
    const { s, clock, runs } = setup('2026-12-20T21:00:00Z'); // 00:00 local
    s.ensureRecurring({ type: 'probe', dedupeKey: 'cycle', recurrence: { kind: 'hourly', fromHour: 7, toHour: 23, minute: 0 } });
    for (let m = 0; m < 24 * 60; m += 5) {
      clock.advance(5 * 60_000);
      await s.tick();
    }
    expect(runs.map((r) => r.at.slice(11))).toEqual(Array.from({ length: 17 }, (_, i) => `${String(i + 7).padStart(2, '0')}:00`));
  });

  it('after downtime, a recurring job runs once then resumes its rhythm', async () => {
    const { s, clock, runs } = setup();
    const job = s.ensureRecurring({ type: 'probe', dedupeKey: 'brief', recurrence: { kind: 'daily', hour: 7, minute: 0 } });
    clock.set(tz.atLocal('2026-12-24', 15)); // down for 3 days
    await s.tick();
    expect(runs).toHaveLength(1);
    expect(runs[0]!.late).toBe(3 * 86_400_000 + 8 * 3_600_000);
    expect(local(new Date(s.get(job.id)!.runAt))).toBe('2026-12-25 07:00');
  });

  it('re-queues jobs interrupted by a crash when a new scheduler starts on the same database', async () => {
    const { db, clock } = setup();
    const crashed = new Scheduler(db, clock, tz, silentLogger);
    crashed.register('probe', () => new Promise(() => undefined)); // never finishes: simulates a crash mid-run
    const job = crashed.schedule({ type: 'probe', runAt: clock.now() });
    void crashed.tick();
    await new Promise((r) => setImmediate(r));
    expect(crashed.get(job.id)?.status).toBe('running');

    const { s, runs } = setup(clock.now().toISOString(), db);
    s.start();
    await s.tick();
    await s.stop();
    expect(runs).toHaveLength(1);
    expect(s.get(job.id)).toMatchObject({ status: 'done', attempts: 2 });
  });

  it('retries with backoff then marks failed', async () => {
    const { s, clock } = setup();
    let calls = 0;
    s.register('flaky', () => {
      calls++;
      throw new Error('boom');
    });
    const job = s.schedule({ type: 'flaky', runAt: clock.now(), maxAttempts: 2 });
    await s.tick();
    expect(s.get(job.id)).toMatchObject({ status: 'pending', lastError: 'boom' });
    await s.tick();
    expect(calls).toBe(1); // backoff not elapsed
    clock.advance(60_000);
    await s.tick();
    expect(s.get(job.id)?.status).toBe('failed');
    expect(calls).toBe(2);
  });

  it('a failing recurring job is never lost', async () => {
    const { s, clock } = setup();
    s.register('bad', () => {
      throw new Error('x');
    });
    const job = s.ensureRecurring({ type: 'bad', dedupeKey: 'r', recurrence: { kind: 'interval', minutes: 10 } });
    clock.advance(10 * 60_000);
    await s.tick();
    clock.advance(60_000);
    await s.tick();
    clock.advance(120_000);
    await s.tick();
    expect(s.get(job.id)).toMatchObject({ status: 'pending', attempts: 0 });
  });

  it('jobs without a handler fail immediately', async () => {
    const { s, clock } = setup();
    const job = s.schedule({ type: 'unknown', runAt: clock.now() });
    await s.tick();
    expect(s.get(job.id)).toMatchObject({ status: 'failed', lastError: expect.stringContaining('No handler') });
  });

  it('ensureRecurring is idempotent and applies new times', () => {
    const { s } = setup();
    const r = { kind: 'daily', hour: 7, minute: 0 } as const;
    const a = s.ensureRecurring({ type: 'probe', dedupeKey: 'x', recurrence: r });
    expect(s.ensureRecurring({ type: 'probe', dedupeKey: 'x', recurrence: r }).runAt).toBe(a.runAt);
    const b = s.ensureRecurring({ type: 'probe', dedupeKey: 'x', recurrence: { ...r, hour: 6, minute: 30 } });
    expect(local(new Date(b.runAt))).toBe('2026-12-22 06:30');
  });

  it('reschedule re-arms a cancelled job under the same key', async () => {
    const { s, clock, runs } = setup();
    s.schedule({ type: 'probe', runAt: clock.now(), dedupeKey: 'r1' });
    s.cancel('r1');
    s.reschedule({ type: 'probe', runAt: clock.now(), dedupeKey: 'r1', payload: { v: 2 } });
    await s.tick();
    expect(runs).toEqual([expect.objectContaining({ payload: { v: 2 } })]);
  });

  it('cancel by id or dedupe key', async () => {
    const { s, clock, runs, db } = setup();
    s.schedule({ type: 'probe', runAt: clock.now(), dedupeKey: 'c1' });
    const j = s.schedule({ type: 'probe', runAt: clock.now() });
    expect(s.cancel('c1')).toBe(true);
    expect(s.cancel(j.id)).toBe(true);
    await s.tick();
    expect(runs).toHaveLength(0);
    expect(db.select().from(jobs).all().every((r) => r.status === 'cancelled')).toBe(true);
  });

  it('the real timer fires due jobs', async () => {
    const s = new Scheduler(createTestDb(), systemClock, tz, silentLogger);
    let ran = false;
    s.register('t', () => void (ran = true));
    s.start();
    s.schedule({ type: 't', runAt: new Date(Date.now() + 20) });
    await new Promise((r) => setTimeout(r, 150));
    await s.stop();
    expect(ran).toBe(true);
  });
});
