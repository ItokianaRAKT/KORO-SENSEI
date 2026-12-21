import { and, asc, eq, inArray, lte } from 'drizzle-orm';
import type { Clock } from '../../core/clock.js';
import { errorMessage } from '../../core/errors.js';
import { newId } from '../../core/ids.js';
import type { Logger } from '../../core/logger.js';
import type { TimeZone } from '../../core/time.js';
import type { Db } from '../../db/client.js';
import { nextOccurrence, recurrenceSchema, type Recurrence } from './recurrence.js';
import { jobs } from './schema.js';

export type Job = typeof jobs.$inferSelect;

export interface JobContext {
  job: Job;
  payload: Record<string, unknown>;
  scheduledFor: Date;
  now: Date;
  /** How late this run is (restart, downtime). Handlers decide whether a stale run still makes sense. */
  lateByMs: number;
}

export type JobHandler = (ctx: JobContext) => Promise<void> | void;

export interface ScheduleInput {
  type: string;
  runAt: Date;
  payload?: Record<string, unknown>;
  recurrence?: Recurrence;
  /** Logical identity: scheduling the same key twice keeps the first job. */
  dedupeKey?: string;
  maxAttempts?: number;
}

const MAX_TIMER_MS = 30_000;
const retryDelayMs = (attempt: number) => Math.min(60_000 * 2 ** (attempt - 1), 3_600_000);

/**
 * Persistent scheduler: one timer, at-least-once execution.
 * - Due jobs are claimed atomically (pending → running) before running.
 * - Jobs left `running` by a crash are re-queued on start: handlers must be idempotent.
 * - A recurring job that missed several occurrences runs once, then resumes its rhythm.
 */
export class Scheduler {
  private readonly handlers = new Map<string, JobHandler>();
  private timer: NodeJS.Timeout | undefined;
  private ticking: Promise<void> | undefined;
  private stopped = true;

  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly tz: TimeZone,
    private readonly logger: Logger,
  ) {}

  register(type: string, handler: JobHandler): void {
    if (this.handlers.has(type)) throw new Error(`Duplicate job handler: ${type}`);
    this.handlers.set(type, handler);
  }

  schedule(input: ScheduleInput): Job {
    const now = this.clock.now().toISOString();
    const row = {
      id: newId(),
      type: input.type,
      runAt: input.runAt.toISOString(),
      recurrence: input.recurrence ? recurrenceSchema.parse(input.recurrence) : null,
      payload: input.payload ?? {},
      status: 'pending' as const,
      maxAttempts: input.maxAttempts ?? 3,
      dedupeKey: input.dedupeKey ?? null,
      createdAt: now,
      updatedAt: now,
    };
    const inserted = this.db.insert(jobs).values(row).onConflictDoNothing({ target: jobs.dedupeKey }).returning().get();
    const job = inserted ?? this.db.select().from(jobs).where(eq(jobs.dedupeKey, input.dedupeKey as string)).get();
    if (!job) throw new Error('Job insertion failed');
    this.wake();
    return job;
  }

  /** Creates or updates a recurring job identified by `dedupeKey` (e.g. configurable routines). */
  ensureRecurring(input: { type: string; dedupeKey: string; recurrence: Recurrence; payload?: Record<string, unknown> }): Job {
    const recurrence = recurrenceSchema.parse(input.recurrence);
    const existing = this.db.select().from(jobs).where(eq(jobs.dedupeKey, input.dedupeKey)).get();
    const runAt = nextOccurrence(recurrence, this.clock.now(), this.tz);
    if (!existing) return this.schedule({ ...input, recurrence, runAt });
    const changed = JSON.stringify(existing.recurrence) !== JSON.stringify(recurrence);
    const revive = existing.status === 'failed' || existing.status === 'cancelled' || existing.status === 'done';
    if (!changed && !revive) return existing;
    const updated = this.db
      .update(jobs)
      .set({
        recurrence,
        payload: input.payload ?? existing.payload,
        status: existing.status === 'running' ? 'running' : 'pending',
        runAt: runAt.toISOString(),
        attempts: 0,
        updatedAt: this.clock.now().toISOString(),
      })
      .where(eq(jobs.id, existing.id))
      .returning()
      .get() as Job;
    this.wake();
    return updated;
  }

  /** Creates the job for `dedupeKey`, or re-arms the existing one (even if done/cancelled) with new timing. */
  reschedule(input: ScheduleInput & { dedupeKey: string }): Job {
    const existing = this.db.select().from(jobs).where(eq(jobs.dedupeKey, input.dedupeKey)).get();
    if (!existing) return this.schedule(input);
    if (existing.status === 'running') throw new Error(`Job ${input.dedupeKey} is running`);
    const updated = this.db
      .update(jobs)
      .set({
        runAt: input.runAt.toISOString(),
        recurrence: input.recurrence ? recurrenceSchema.parse(input.recurrence) : null,
        payload: input.payload ?? existing.payload,
        status: 'pending',
        attempts: 0,
        lastError: null,
        updatedAt: this.clock.now().toISOString(),
      })
      .where(eq(jobs.id, existing.id))
      .returning()
      .get() as Job;
    this.wake();
    return updated;
  }

  cancel(idOrKey: string): boolean {
    const res = this.db
      .update(jobs)
      .set({ status: 'cancelled', updatedAt: this.clock.now().toISOString() })
      .where(and(inArray(jobs.status, ['pending', 'failed']), eq(jobs.id, idOrKey)))
      .run();
    if (res.changes > 0) return true;
    return (
      this.db
        .update(jobs)
        .set({ status: 'cancelled', updatedAt: this.clock.now().toISOString() })
        .where(and(inArray(jobs.status, ['pending', 'failed']), eq(jobs.dedupeKey, idOrKey)))
        .run().changes > 0
    );
  }

  get(idOrKey: string): Job | undefined {
    return (
      this.db.select().from(jobs).where(eq(jobs.id, idOrKey)).get() ??
      this.db.select().from(jobs).where(eq(jobs.dedupeKey, idOrKey)).get()
    );
  }

  /** Re-queues jobs interrupted by a crash, then starts the timer. */
  start(): void {
    const recovered = this.db
      .update(jobs)
      .set({ status: 'pending', updatedAt: this.clock.now().toISOString() })
      .where(eq(jobs.status, 'running'))
      .run().changes;
    if (recovered > 0) this.logger.warn({ recovered }, 'Re-queued jobs interrupted by a previous stop');
    this.stopped = false;
    this.wake();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.ticking;
  }

  /** Runs every due job once. Safe to call concurrently: overlapping calls share one pass. */
  tick(): Promise<void> {
    this.ticking ??= this.runDue().finally(() => {
      this.ticking = undefined;
      this.wake();
    });
    return this.ticking;
  }

  private async runDue(): Promise<void> {
    const now = this.clock.now();
    const due = this.db
      .select()
      .from(jobs)
      .where(and(eq(jobs.status, 'pending'), lte(jobs.runAt, now.toISOString())))
      .orderBy(asc(jobs.runAt))
      .all();
    for (const job of due) await this.runOne(job);
  }

  private async runOne(job: Job): Promise<void> {
    const claimed = this.db
      .update(jobs)
      .set({ status: 'running', attempts: job.attempts + 1, updatedAt: this.clock.now().toISOString() })
      .where(and(eq(jobs.id, job.id), eq(jobs.status, 'pending')))
      .returning()
      .get();
    if (!claimed) return; // already taken
    const handler = this.handlers.get(job.type);
    const now = this.clock.now();
    const scheduledFor = new Date(job.runAt);
    const log = this.logger.child({ jobId: job.id, type: job.type });
    try {
      if (!handler) throw new Error(`No handler registered for job type "${job.type}"`);
      await handler({ job: claimed, payload: claimed.payload, scheduledFor, now, lateByMs: now.getTime() - scheduledFor.getTime() });
      this.finish(claimed, null);
      log.debug('Job done');
    } catch (err) {
      log.error({ err, attempt: claimed.attempts }, 'Job failed');
      this.finish(claimed, errorMessage(err), !handler);
    }
  }

  private finish(job: Job, error: string | null, fatal = false): void {
    const now = this.clock.now();
    const base = { updatedAt: now.toISOString(), lastRunAt: now.toISOString(), lastError: error };
    if (error && !fatal && job.attempts < job.maxAttempts) {
      const runAt = new Date(now.getTime() + retryDelayMs(job.attempts)).toISOString();
      this.db.update(jobs).set({ ...base, status: 'pending', runAt }).where(eq(jobs.id, job.id)).run();
      return;
    }
    if (job.recurrence) {
      // Next occurrence after *now*: missed occurrences are not replayed one by one.
      const runAt = nextOccurrence(job.recurrence, now, this.tz).toISOString();
      this.db.update(jobs).set({ ...base, status: 'pending', runAt, attempts: 0 }).where(eq(jobs.id, job.id)).run();
      return;
    }
    this.db.update(jobs).set({ ...base, status: error ? 'failed' : 'done' }).where(eq(jobs.id, job.id)).run();
  }

  private wake(): void {
    if (this.stopped || this.ticking) return;
    clearTimeout(this.timer);
    const next = this.db
      .select({ runAt: jobs.runAt })
      .from(jobs)
      .where(eq(jobs.status, 'pending'))
      .orderBy(asc(jobs.runAt))
      .limit(1)
      .get();
    if (!next) {
      this.timer = setTimeout(() => this.wake(), MAX_TIMER_MS);
      return;
    }
    // Capped so a system clock change or an externally inserted job is picked up quickly.
    const delay = Math.min(Math.max(new Date(next.runAt).getTime() - this.clock.now().getTime(), 0), MAX_TIMER_MS);
    this.timer = setTimeout(() => void this.tick(), delay);
  }
}
