import { sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { baseColumns } from '../../db/columns.js';

/** `late` is not stored: an open commitment past its due date is late (derived on read). */
export const commitmentStatuses = ['open', 'done', 'cancelled'] as const;
export type CommitmentStatus = (typeof commitmentStatuses)[number];

export const commitments = sqliteTable('commitments', {
  ...baseColumns(),
  description: text('description').notNull(),
  context: text('context').notNull().default(''),
  counterpart: text('counterpart'),
  dueAt: text('due_at'),
  status: text('status', { enum: commitmentStatuses }).notNull(),
  doneAt: text('done_at'),
});
