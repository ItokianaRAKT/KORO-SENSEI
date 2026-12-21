import { sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { baseColumns } from '../../db/columns.js';
import { projects } from '../projects/schema.js';

export const horizons = ['short', 'medium', 'long'] as const;
export const goalStatuses = ['active', 'achieved', 'abandoned'] as const;
export type Horizon = (typeof horizons)[number];
export type GoalStatus = (typeof goalStatuses)[number];

export const goals = sqliteTable('goals', {
  ...baseColumns(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  horizon: text('horizon', { enum: horizons }).notNull(),
  status: text('status', { enum: goalStatuses }).notNull(),
  dueAt: text('due_at'),
  projectId: text('project_id').references(() => projects.id, { onDelete: 'set null' }),
});
