import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { baseColumns } from '../../db/columns.js';

/** Weekly free slots, local wall-clock HH:mm. */
export const availability = sqliteTable('availability', {
  ...baseColumns(),
  weekday: integer('weekday').notNull(),
  start: text('start').notNull(),
  end: text('end').notNull(),
});

/** One-off changes for a local date: unavailable (whole day or slot) or an extra available slot. */
export const availabilityExceptions = sqliteTable('availability_exceptions', {
  ...baseColumns(),
  date: text('date').notNull(),
  kind: text('kind', { enum: ['unavailable', 'available'] }).notNull(),
  start: text('start'),
  end: text('end'),
  note: text('note'),
});

export interface PlanBlock {
  start: string; // ISO UTC
  end: string;
  taskId: string;
  title: string;
}

export interface PlanContent {
  days: { date: string; freeMinutes: number; blocks: PlanBlock[] }[];
  unscheduled: { taskId: string; title: string; reason: string }[];
  conflicts: string[];
  fixed: string[];
}

export const plans = sqliteTable(
  'plans',
  {
    ...baseColumns(),
    kind: text('kind', { enum: ['daily', 'weekly'] }).notNull(),
    /** Local date of the day, or Monday of the week. */
    date: text('date').notNull(),
    content: text('content', { mode: 'json' }).$type<PlanContent>().notNull(),
    status: text('status', { enum: ['proposed', 'accepted', 'rejected'] }).notNull(),
  },
  (t) => [uniqueIndex('plans_kind_date_idx').on(t.kind, t.date)],
);
