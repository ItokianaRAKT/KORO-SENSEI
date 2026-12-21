import { index, integer, jsonb, pgTable, text } from 'drizzle-orm/pg-core';
import { baseColumns } from '../../db/columns.js';
import type { Recurrence } from './recurrence.js';

export const jobs = pgTable(
  'jobs',
  {
    ...baseColumns(),
    type: text('type').notNull(),
    runAt: text('run_at').notNull(),
    recurrence: jsonb('recurrence').$type<Recurrence>(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    status: text('status', { enum: ['pending', 'running', 'done', 'failed', 'cancelled'] }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(3),
    lastError: text('last_error'),
    lastRunAt: text('last_run_at'),
    /** While `running`: the claim is valid until then; past it, another worker may take the job over. */
    leaseUntil: text('lease_until'),
    /** Random id of the current claim: only its holder may conclude the run. */
    claimId: text('claim_id'),
    dedupeKey: text('dedupe_key').unique(),
  },
  (t) => [index('jobs_due_idx').on(t.status, t.runAt)],
);

/** Execution history (one row per attempt), pruned after 30 days. */
export const jobRuns = pgTable(
  'job_runs',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    jobId: text('job_id').notNull(),
    type: text('type').notNull(),
    scheduledFor: text('scheduled_for').notNull(),
    startedAt: text('started_at').notNull(),
    finishedAt: text('finished_at').notNull(),
    attempt: integer('attempt').notNull(),
    status: text('status', { enum: ['ok', 'error'] }).notNull(),
    error: text('error'),
  },
  (t) => [index('job_runs_job_idx').on(t.jobId, t.id), index('job_runs_started_idx').on(t.startedAt)],
);
