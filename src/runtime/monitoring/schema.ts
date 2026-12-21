import { index, integer, pgTable, text } from 'drizzle-orm/pg-core';

export const monitorCycles = pgTable('monitor_cycles', {
  /** Local hour slot, e.g. 2026-12-21T09. */
  slot: text('slot').primaryKey(),
  startedAt: text('started_at').notNull(),
  finishedAt: text('finished_at'),
  findingsCount: integer('findings_count').notNull().default(0),
  aiCalls: integer('ai_calls').notNull().default(0),
});

export const detectionDecisions = ['ignore', 'notify', 'propose', 'act'] as const;

export const detections = pgTable(
  'detections',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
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
