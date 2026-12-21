import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { z } from 'zod';
import { baseColumns } from '../../db/columns.js';

export const frequencySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('daily') }),
  /** Specific ISO weekdays (1 = Monday … 7 = Sunday). */
  z.object({ type: z.literal('weekdays'), days: z.array(z.number().int().min(1).max(7)).min(1) }),
  /** N times per ISO week, any days. */
  z.object({ type: z.literal('weekly'), times: z.number().int().min(1).max(7) }),
]);
export type Frequency = z.infer<typeof frequencySchema>;

export const habits = sqliteTable('habits', {
  ...baseColumns(),
  title: text('title').notNull(),
  frequency: text('frequency', { mode: 'json' }).$type<Frequency>().notNull(),
  active: integer('active', { mode: 'boolean' }).notNull(),
});

export const habitLogs = sqliteTable(
  'habit_logs',
  {
    ...baseColumns(),
    habitId: text('habit_id')
      .notNull()
      .references(() => habits.id, { onDelete: 'cascade' }),
    /** Local date YYYY-MM-DD in the owner's timezone. */
    date: text('date').notNull(),
    note: text('note'),
  },
  (t) => [uniqueIndex('habit_logs_habit_date_idx').on(t.habitId, t.date)],
);
