import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { baseColumns } from '../../db/columns.js';
import type { Recurrence } from './recurrence.js';

export const jobs = sqliteTable(
  'jobs',
  {
    ...baseColumns(),
    type: text('type').notNull(),
    runAt: text('run_at').notNull(),
    recurrence: text('recurrence', { mode: 'json' }).$type<Recurrence>(),
    payload: text('payload', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
    status: text('status', { enum: ['pending', 'running', 'done', 'failed', 'cancelled'] }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(3),
    lastError: text('last_error'),
    lastRunAt: text('last_run_at'),
    dedupeKey: text('dedupe_key').unique(),
  },
  (t) => [index('jobs_due_idx').on(t.status, t.runAt)],
);
