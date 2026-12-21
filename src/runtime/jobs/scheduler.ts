import { and, asc, desc, eq, inArray, isNull, lt, lte, or } from 'drizzle-orm';
import type { Clock } from '../../core/clock.js';
import { errorMessage } from '../../core/errors.js';
import { newId } from '../../core/ids.js';
import type { Logger } from '../../core/logger.js';
import type { TimeZone } from '../../core/time.js';
import { detached, first, type Db } from '../../db/client.js';
import { nextOccurrence, recurrenceSchema, type Recurrence } from './recurrence.js';
import { jobRuns, jobs } from './schema.js';

export type Job = typeof jobs.$inferSelect;
export type JobRun = typeof jobRuns.$inferSelect;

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
/** A claimed job must finish within this delay; past it the claim is considered abandoned (crash) and the job is retried. */
export const LEASE_MS = 10 * 60_000;
const HISTORY_DAYS = 30;
const retryDelayMs = (attempt: number) => Math.min(60_000 * 2 ** (attempt - 1), 3_600_000);

/**
 * Persistent scheduler: one timer, at-least-once execution, safe with several processes on one database.
 * - Due jobs are claimed atomically (pending → running, with a lease) before running: one runner per job.
 * - A job whose lease expired (its process crashed) is claimed again: handlers must be idempotent.
 * - A recurring job that missed several occurrences runs once, then resumes its rhythm.
 * - Every attempt is recorded in `job_runs`.
 */
export class Scheduler {
  private readonly handlers = new Map<string, JobHandler>();
  private timer: NodeJS.Timeout | undefined;
  private ticking: Promise<void> | undefined;
  private waking: Promise<void> | undefined;
  private lastPrune = 0;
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

  async schedule(input: ScheduleInput): Promise<Job> {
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
    const inserted = await this.db.insert(jobs).values(row).onConflictDoNothing({ target: jobs.dedupeKey }).returning().then(first);
    const job = inserted ?? (await this.db.select().from(jobs).where(eq(jobs.dedupeKey, input.dedupeKey as string)).then(first));
    if (!job) throw new Error('Job insertion failed');
    this.wake();
    return job;
  }

  /** Creates or updates a recurring job identified by `dedupeKey` (e.g. configurable routines). */
  async ensureRecurring(input: { type: string; dedupeKey: string; recurrence: Recurrence; payload?: Record<string, unknown> }): Promise<Job> {
    const recurrence = recurrenceSchema.parse(input.recurrence);
    const existing = await this.db.select().from(jobs).where(eq(jobs.dedupeKey, input.dedupeKey)).then(first);
    const runAt = nextOccurrence(recurrence, this.clock.now(), this.tz);
    if (!existing) return this.schedule({ ...input, recurrence, runAt });
    // jsonb does not keep key order: compare canonical forms, or every restart would look like a change and skip catch-up.
    const changed = canonical(existing.recurrence) !== canonical(recurrence);
    const revive = existing.status === 'failed' || existing.status === 'cancelled' || existing.status === 'done';
    if (!changed && !revive) return existing;
    const updated = (await this.db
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
      .then(first)) as Job;
    this.wake();
    return updated;
  }

  /** Creates the job for `dedupeKey`, or re-arms the existing one (even if done/cancelled) with new timing. */
  async reschedule(input: ScheduleInput & { dedupeKey: string }): Promise<Job> {
    const existing = await this.db.select().from(jobs).where(eq(jobs.dedupeKey, input.dedupeKey)).then(first);
    if (!existing) return this.schedule(input);
    if (existing.status === 'running') throw new Error(`Job ${input.dedupeKey} is running`);
    const updated = (await this.db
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
      .then(first)) as Job;
    this.wake();
    return updated;
  }

  async cancel(idOrKey: string): Promise<boolean> {
    const rows = await this.db
      .update(jobs)
      .set({ status: 'cancelled', updatedAt: this.clock.now().toISOString() })
      .where(and(inArray(jobs.status, ['pending', 'failed']), or(eq(jobs.id, idOrKey), eq(jobs.dedupeKey, idOrKey))))
      .returning({ id: jobs.id });
    return rows.length > 0;
  }

  async get(idOrKey: string): Promise<Job | undefined> {
    return this.db
      .select()
      .from(jobs)
      .where(or(eq(jobs.id, idOrKey), eq(jobs.dedupeKey, idOrKey)))
      .then(first);
  }

  async history(jobIdOrKey: string, limit = 20): Promise<JobRun[]> {
    const job = await this.get(jobIdOrKey);
    if (!job) return [];
    return this.db.select().from(jobRuns).where(eq(jobRuns.jobId, job.id)).orderBy(desc(jobRuns.id)).limit(limit);
  }

  /** Starts the timer. Jobs interrupted by a crash are taken over once their lease expires. */
  start(): void {
    this.stopped = false;
    this.wake();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.waking;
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
    const now = this.clock.now().toISOString();
    const due = await this.db
      .select()
      .from(jobs)
      .where(
        or(
          and(eq(jobs.status, 'pending'), lte(jobs.runAt, now)),
          and(eq(jobs.status, 'running'), lt(jobs.leaseUntil, now)), // abandoned by a crashed process
        ),
      )
      .orderBy(asc(jobs.runAt));
    for (const job of due) await this.runOne(job);
    await this.pruneHistory();
  }

  private async runOne(job: Job): Promise<void> {
    const startedAt = this.clock.now();
    // Atomic claim: succeeds only if the row is still exactly in the state we read.
    const claimed = await this.db
      .update(jobs)
      .set({
        status: 'running',
        attempts: job.attempts + 1,
        leaseUntil: new Date(startedAt.getTime() + LEASE_MS).toISOString(),
        claimId: newId(),
        updatedAt: startedAt.toISOString(),
      })
      // Compare-and-set on the row as read (status + previous claim): two runners cannot both win.
      .where(and(eq(jobs.id, job.id), eq(jobs.status, job.status), job.claimId ? eq(jobs.claimId, job.claimId) : isNull(jobs.claimId)))
      .returning()
      .then(first);
    if (!claimed) return; // taken by another runner
    const log = this.logger.child({ jobId: job.id, type: job.type });
    if (job.status === 'running') log.warn('Taking over a job abandoned by a stopped process');
    const handler = this.handlers.get(job.type);
    const scheduledFor = new Date(job.runAt);
    let error: string | null = null;
    try {
      if (!handler) throw new Error(`No handler registered for job type "${job.type}"`);
      await handler({ job: claimed, payload: claimed.payload, scheduledFor, now: startedAt, lateByMs: startedAt.getTime() - scheduledFor.getTime() });
      log.debug('Job done');
    } catch (err) {
      error = errorMessage(err);
      log.error({ err, attempt: claimed.attempts }, 'Job failed');
    }
    await this.db.insert(jobRuns).values({
      jobId: job.id,
      type: job.type,
      scheduledFor: job.runAt,
      startedAt: startedAt.toISOString(),
      finishedAt: this.clock.now().toISOString(),
      attempt: claimed.attempts,
      status: error ? 'error' : 'ok',
      error,
    });
    await this.finish(claimed, error, !handler);
  }

  private async finish(job: Job, error: string | null, fatal = false): Promise<void> {
    const now = this.clock.now();
    const base = { updatedAt: now.toISOString(), lastRunAt: now.toISOString(), lastError: error, leaseUntil: null, claimId: null };
    // Only the holder of the claim may conclude it (guards against a takeover after an expired lease).
    const mine = and(eq(jobs.id, job.id), eq(jobs.status, 'running'), eq(jobs.claimId, job.claimId as string));
    if (error && !fatal && job.attempts < job.maxAttempts) {
      const runAt = new Date(now.getTime() + retryDelayMs(job.attempts)).toISOString();
      await this.db.update(jobs).set({ ...base, status: 'pending', runAt }).where(mine);
      return;
    }
    if (job.recurrence) {
      // Next occurrence after *now*: missed occurrences are not replayed one by one.
      const runAt = nextOccurrence(job.recurrence, now, this.tz).toISOString();
      await this.db.update(jobs).set({ ...base, status: 'pending', runAt, attempts: 0 }).where(mine);
      return;
    }
    await this.db.update(jobs).set({ ...base, status: error ? 'failed' : 'done' }).where(mine);
  }

  private async pruneHistory(): Promise<void> {
    const now = this.clock.now().getTime();
    if (now - this.lastPrune < 24 * 3_600_000) return;
    this.lastPrune = now;
    await this.db.delete(jobRuns).where(lt(jobRuns.startedAt, new Date(now - HISTORY_DAYS * 24 * 3_600_000).toISOString()));
  }

  private wake(): void {
    if (this.stopped || this.ticking) return;
    this.waking = detached(() => this.arm()).catch((err: unknown) => {
      this.logger.error({ err }, 'Scheduler wake failed; retrying');
      if (!this.stopped) this.timer = setTimeout(() => this.wake(), MAX_TIMER_MS);
    });
  }

  private async arm(): Promise<void> {
    const next = await this.db
      .select({ runAt: jobs.runAt, status: jobs.status, leaseUntil: jobs.leaseUntil })
      .from(jobs)
      .where(inArray(jobs.status, ['pending', 'running']))
      .orderBy(asc(jobs.runAt))
      .then((rows) => rows.map((r) => (r.status === 'running' ? (r.leaseUntil ?? r.runAt) : r.runAt)).sort()[0]);
    if (this.stopped || this.ticking) return;
    clearTimeout(this.timer);
    // Capped so a system clock change or a job inserted by another process is picked up quickly.
    const delay = next ? Math.min(Math.max(new Date(next).getTime() - this.clock.now().getTime(), 0), MAX_TIMER_MS) : MAX_TIMER_MS;
    this.timer = setTimeout(() => (next ? void this.tick() : this.wake()), delay);
  }
}

/** JSON with sorted keys, for order-insensitive comparison. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v,
  );
}
