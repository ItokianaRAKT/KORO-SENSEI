import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const monitorCycles = sqliteTable('monitor_cycles', {
  /** Local hour slot, e.g. 2026-12-21T09. */
  slot: text('slot').primaryKey(),
  startedAt: text('started_at').notNull(),
  finishedAt: text('finished_at'),
  findingsCount: integer('findings_count').notNull().default(0),
  aiCalls: integer('ai_calls').notNull().default(0),
});

export const detectionDecisions = ['ignore', 'notify', 'propose', 'act'] as const;

export const detections = sqliteTable(
  'detections',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    at: text('at').notNull(),
    slot: text('slot').notNull(),
    detector: text('detector').notNull(),
    subjectType: text('subject_type').notNull(),
    subjectId: text('subject_id').notNull(),
    /** Identity of the situation: the same fingerprint is never reported twice. */
    fingerprint: text('fingerprint').notNull().unique(),
    severity: integer('severity').notNull(),
    message: text('message').notNull(),
    decision: text('decision', { enum: detectionDecisions }).notNull(),
    cooldownUntil: text('cooldown_until'),
  },
  (t) => [index('detections_subject_idx').on(t.detector, t.subjectId)],
);
