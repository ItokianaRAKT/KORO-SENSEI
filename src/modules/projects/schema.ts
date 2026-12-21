import { pgTable, index, integer, text } from 'drizzle-orm/pg-core';
import { baseColumns } from '../../db/columns.js';

export const projectStatuses = ['active', 'paused', 'archived', 'done'] as const;
export const priorities = ['low', 'medium', 'high'] as const;
export type ProjectStatus = (typeof projectStatuses)[number];
export type Priority = (typeof priorities)[number];

export const projects = pgTable('projects', {
  ...baseColumns(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  status: text('status', { enum: projectStatuses }).notNull(),
  priority: text('priority', { enum: priorities }).notNull(),
  dueAt: text('due_at'),
  lastActivityAt: text('last_activity_at').notNull(),
});

const projectRef = () =>
  text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' });

export const projectSteps = pgTable(
  'project_steps',
  {
    ...baseColumns(),
    projectId: projectRef(),
    position: integer('position').notNull(),
    title: text('title').notNull(),
    status: text('status', { enum: ['todo', 'done'] }).notNull(),
    doneAt: text('done_at'),
  },
  (t) => [index('project_steps_project_idx').on(t.projectId, t.position)],
);

export const projectNotes = pgTable('project_notes', {
  ...baseColumns(),
  projectId: projectRef(),
  content: text('content').notNull(),
});

export const projectEvents = pgTable(
  'project_events',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    projectId: projectRef(),
    at: text('at').notNull(),
    type: text('type').notNull(),
    detail: text('detail').notNull(),
  },
  (t) => [index('project_events_project_idx').on(t.projectId, t.id)],
);
