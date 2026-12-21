import { index, integer, sqliteTable, text, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { baseColumns } from '../../db/columns.js';
import { goals } from '../goals/schema.js';
import { priorities, projects } from '../projects/schema.js';

export const taskStatuses = ['todo', 'doing', 'done', 'cancelled'] as const;
export type TaskStatus = (typeof taskStatuses)[number];

export const tasks = sqliteTable(
  'tasks',
  {
    ...baseColumns(),
    title: text('title').notNull(),
    notes: text('notes').notNull().default(''),
    parentId: text('parent_id').references((): AnySQLiteColumn => tasks.id, { onDelete: 'cascade' }),
    projectId: text('project_id').references(() => projects.id, { onDelete: 'set null' }),
    goalId: text('goal_id').references(() => goals.id, { onDelete: 'set null' }),
    priority: text('priority', { enum: priorities }).notNull(),
    status: text('status', { enum: taskStatuses }).notNull(),
    dueAt: text('due_at'),
    estimateMin: integer('estimate_min'),
    doneAt: text('done_at'),
  },
  (t) => [index('tasks_status_due_idx').on(t.status, t.dueAt), index('tasks_parent_idx').on(t.parentId)],
);
