import { pgTable, integer, jsonb, uniqueIndex, text } from 'drizzle-orm/pg-core';
import { baseColumns } from '../../db/columns.js';

/** Weekly free slots, local wall-clock HH:mm. */
export const availability = pgTable('availability', {
  ...baseColumns(),
  weekday: integer('weekday').notNull(),
  start: text('start').notNull(),
  end: text('end').notNull(),
});

/** One-off changes for a local date: unavailable (whole day or slot) or an extra available slot. */
export const availabilityExceptions = pgTable('availability_exceptions', {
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

export const plans = pgTable(
  'plans',
  {
    ...baseColumns(),
    kind: text('kind', { enum: ['daily', 'weekly'] }).notNull(),
    /** Local date of the day, or Monday of the week. */
    date: text('date').notNull(),
    content: jsonb('content').$type<PlanContent>().notNull(),
    status: text('status', { enum: ['proposed', 'accepted', 'rejected'] }).notNull(),
  },
  (t) => [uniqueIndex('plans_kind_date_idx').on(t.kind, t.date)],
);
