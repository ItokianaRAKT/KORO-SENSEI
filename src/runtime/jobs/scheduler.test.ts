import { describe, expect, it, vi } from 'vitest';
import { FakeClock, systemClock } from '../../core/clock.js';
import { silentLogger } from '../../core/logger.js';
import { TimeZone } from '../../core/time.js';
import type { Db } from '../../db/client.js';
import { createTestDb } from '../../testing/db.js';
import { nextOccurrence } from './recurrence.js';
import { LEASE_MS, Scheduler } from './scheduler.js';
import { jobs } from './schema.js';

const tz = new TimeZone('Indian/Antananarivo');
const local = (d: Date) => tz.local(d).toFormat('yyyy-MM-dd HH:mm');

async function setup(start = '2026-12-21T03:30:00Z' /* 06:30 local */, existing?: Db) {
  const db = existing ?? (await createTestDb());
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
    const { s, clock, runs } = await setup();
    const job = await s.schedule({ type: 'probe', runAt: tz.atLocal('2026-12-21', 7), payload: { a: 1 } });
    await s.tick();
    expect(runs).toHaveLength(0);
    clock.set(tz.atLocal('2026-12-21', 7));
    await Promise.all([s.tick(), s.tick()]);
    await s.tick();
    expect(runs).toEqual([{ at: '2026-12-21 07:00', late: 0, payload: { a: 1 } }]);
    expect((await s.get(job.id))?.status).toBe('done');
  });

  it('dedupe key keeps a single logical job', async () => {
    const { s, clock, runs } = await setup();
    const a = await s.schedule({ type: 'probe', runAt: clock.now(), dedupeKey: 'k' });
    const b = await s.schedule({ type: 'probe', runAt: clock.now(), dedupeKey: 'k' });
    expect(b.id).toBe(a.id);
    await s.tick();
    expect(runs).toHaveLength(1);
  });

  it('runs the hourly monitoring rhythm 07:00-23:00 over a whole day', async () => {
    const { s, clock, runs } = await setup('2026-12-20T21:00:00Z'); // 00:00 local
    await s.ensureRecurring({ type: 'probe', dedupeKey: 'cycle', recurrence: { kind: 'hourly', fromHour: 7, toHour: 23, minute: 0 } });
    for (let m = 0; m < 24 * 60; m += 5) {
      clock.advance(5 * 60_000);
      await s.tick();
    }
    expect(runs.map((r) => r.at.slice(11))).toEqual(Array.from({ length: 17 }, (_, i) => `${String(i + 7).padStart(2, '0')}:00`));
  });

  it('after downtime, a recurring job runs once then resumes its rhythm', async () => {
    const { s, clock, runs } = await setup();
    const job = await s.ensureRecurring({ type: 'probe', dedupeKey: 'brief', recurrence: { kind: 'daily', hour: 7, minute: 0 } });
    clock.set(tz.atLocal('2026-12-24', 15)); // down for 3 days
    await s.tick();
    expect(runs).toHaveLength(1);
    expect(runs[0]!.late).toBe(3 * 86_400_000 + 8 * 3_600_000);
    expect(local(new Date((await s.get(job.id))!.runAt))).toBe('2026-12-25 07:00');
  });

  it('a restart after downtime still catches up: re-declaring the same recurrence keeps the missed run', async () => {
    const first = await setup();
    const rec = { kind: 'hourly', fromHour: 7, toHour: 23, minute: 0 } as const;
    await first.s.ensureRecurring({ type: 'probe', dedupeKey: 'cycle', recurrence: rec });
    // The process stops; a new one starts at 12:30 on the same database and declares its jobs again (jsonb reorders keys).
    const later = await setup('2026-12-21T09:30:00Z', first.db);
    await later.s.ensureRecurring({ type: 'probe', dedupeKey: 'cycle', recurrence: rec });
    await later.s.tick();
    expect(later.runs.map((r) => [r.at, r.late])).toEqual([['2026-12-21 12:30', 5.5 * 3_600_000]]);
  });

  it('a job interrupted by a crash is taken over once its lease expires, by a new process on the same database', async () => {
    const { db, clock } = await setup();
    const crashed = new Scheduler(db, clock, tz, silentLogger);
    crashed.register('probe', () => new Promise(() => undefined)); // never finishes: simulates a crash mid-run
    const job = await crashed.schedule({ type: 'probe', runAt: clock.now() });
    void crashed.tick();
    await vi.waitFor(async () => expect((await crashed.get(job.id))?.status).toBe('running'));

    const restarted = await setup(clock.now().toISOString(), db);
    const { s, runs } = restarted;
    await s.tick();
    expect(runs).toHaveLength(0); // the claim is still valid: another process may be running it
    restarted.clock.advance(LEASE_MS + 1);
    await s.tick();
    expect(runs).toHaveLength(1);
    expect(await s.get(job.id)).toMatchObject({ status: 'done', attempts: 2, leaseUntil: null, claimId: null });
    expect((await s.history(job.id)).map((r) => r.status)).toEqual(['ok']);
  });

  it('two processes sharing the database run a due job once', async () => {
    const { db, clock, s, runs } = await setup();
    const other = new Scheduler(db, clock, tz, silentLogger);
    let otherRuns = 0;
    other.register('probe', () => void otherRuns++);
    await s.schedule({ type: 'probe', runAt: clock.now() });
    await Promise.all([s.tick(), other.tick()]);
    expect(runs.length + otherRuns).toBe(1);
  });

  it('keeps an execution history of every attempt', async () => {
    const { s, clock } = await setup();
    let n = 0;
    s.register('flaky2', () => {
      if (++n === 1) throw new Error('first');
    });
    const job = await s.schedule({ type: 'flaky2', runAt: clock.now() });
    await s.tick();
    clock.advance(60_000);
    await s.tick();
    expect((await s.history(job.id)).map((r) => [r.attempt, r.status, r.error])).toEqual([
      [2, 'ok', null],
      [1, 'error', 'first'],
    ]);
  });

  it('retries with backoff then marks failed', async () => {
    const { s, clock } = await setup();
    let calls = 0;
    s.register('flaky', () => {
      calls++;
      throw new Error('boom');
    });
    const job = await s.schedule({ type: 'flaky', runAt: clock.now(), maxAttempts: 2 });
    await s.tick();
    expect(await s.get(job.id)).toMatchObject({ status: 'pending', lastError: 'boom' });
    await s.tick();
    expect(calls).toBe(1); // backoff not elapsed
    clock.advance(60_000);
    await s.tick();
    expect((await s.get(job.id))?.status).toBe('failed');
    expect(calls).toBe(2);
  });

  it('a failing recurring job is never lost', async () => {
    const { s, clock } = await setup();
    s.register('bad', () => {
      throw new Error('x');
    });
    const job = await s.ensureRecurring({ type: 'bad', dedupeKey: 'r', recurrence: { kind: 'interval', minutes: 10 } });
    clock.advance(10 * 60_000);
    await s.tick();
    clock.advance(60_000);
    await s.tick();
    clock.advance(120_000);
    await s.tick();
    expect(await s.get(job.id)).toMatchObject({ status: 'pending', attempts: 0 });
  });

  it('jobs without a handler fail immediately', async () => {
    const { s, clock } = await setup();
    const job = await s.schedule({ type: 'unknown', runAt: clock.now() });
    await s.tick();
    expect(await s.get(job.id)).toMatchObject({ status: 'failed', lastError: expect.stringContaining('No handler') });
  });

  it('ensureRecurring is idempotent and applies new times', async () => {
    const { s } = await setup();
    const r = { kind: 'daily', hour: 7, minute: 0 } as const;
    const a = await s.ensureRecurring({ type: 'probe', dedupeKey: 'x', recurrence: r });
    expect((await s.ensureRecurring({ type: 'probe', dedupeKey: 'x', recurrence: r })).runAt).toBe(a.runAt);
    const b = await s.ensureRecurring({ type: 'probe', dedupeKey: 'x', recurrence: { ...r, hour: 6, minute: 30 } });
    expect(local(new Date(b.runAt))).toBe('2026-12-22 06:30');
  });

  it('reschedule re-arms a cancelled job under the same key', async () => {
    const { s, clock, runs } = await setup();
    await s.schedule({ type: 'probe', runAt: clock.now(), dedupeKey: 'r1' });
    await s.cancel('r1');
    await s.reschedule({ type: 'probe', runAt: clock.now(), dedupeKey: 'r1', payload: { v: 2 } });
    await s.tick();
    expect(runs).toEqual([expect.objectContaining({ payload: { v: 2 } })]);
  });

  it('cancel by id or dedupe key', async () => {
    const { s, clock, runs, db } = await setup();
    await s.schedule({ type: 'probe', runAt: clock.now(), dedupeKey: 'c1' });
    const j = await s.schedule({ type: 'probe', runAt: clock.now() });
    expect(await s.cancel('c1')).toBe(true);
    expect(await s.cancel(j.id)).toBe(true);
    await s.tick();
    expect(runs).toHaveLength(0);
    expect((await db.select().from(jobs)).every((r) => r.status === 'cancelled')).toBe(true);
  });

  it('the real timer fires due jobs', async () => {
    const s = new Scheduler((await createTestDb()), systemClock, tz, silentLogger);
    let ran = false;
    s.register('t', () => void (ran = true));
    s.start();
    await s.schedule({ type: 't', runAt: new Date(Date.now() + 20) });
    await new Promise((r) => setTimeout(r, 150));
    await s.stop();
    expect(ran).toBe(true);
  });
});
