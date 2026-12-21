import { sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { baseColumns } from '../../db/columns.js';
import type { Recurrence } from '../../runtime/jobs/recurrence.js';

export const reminders = sqliteTable('reminders', {
  ...baseColumns(),
  message: text('message').notNull(),
  firstAt: text('first_at').notNull(),
  recurrence: text('recurrence', { mode: 'json' }).$type<Recurrence>(),
  targetType: text('target_type'),
  targetId: text('target_id'),
  status: text('status', { enum: ['active', 'paused', 'done', 'deleted'] }).notNull(),
});
