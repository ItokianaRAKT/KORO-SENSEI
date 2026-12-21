import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { baseColumns } from '../../db/columns.js';

export const levels = ['beginner', 'intermediate', 'advanced'] as const;
export type Level = (typeof levels)[number];
const progressStatus = ['todo', 'doing', 'done'] as const;

export const learningPaths = sqliteTable('learning_paths', {
  ...baseColumns(),
  subject: text('subject').notNull(),
  goal: text('goal').notNull(),
  levelInitial: text('level_initial', { enum: levels }).notNull(),
  status: text('status', { enum: ['active', 'paused', 'done'] }).notNull(),
});

const pathRef = () =>
  text('path_id')
    .notNull()
    .references(() => learningPaths.id, { onDelete: 'cascade' });

export const learningModules = sqliteTable('learning_modules', {
  ...baseColumns(),
  pathId: pathRef(),
  position: integer('position').notNull(),
  title: text('title').notNull(),
  status: text('status', { enum: progressStatus }).notNull(),
});

export const learningSteps = sqliteTable(
  'learning_steps',
  {
    ...baseColumns(),
    moduleId: text('module_id')
      .notNull()
      .references(() => learningModules.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    title: text('title').notNull(),
    content: text('content').notNull(),
    status: text('status', { enum: progressStatus }).notNull(),
    doneAt: text('done_at'),
  },
  (t) => [index('learning_steps_module_idx').on(t.moduleId, t.position)],
);

export const skillGaps = sqliteTable('skill_gaps', {
  ...baseColumns(),
  pathId: pathRef(),
  topic: text('topic').notNull(),
  severity: integer('severity').notNull(),
  intervalDays: integer('interval_days').notNull(),
  nextReviewAt: text('next_review_at').notNull(),
  resolvedAt: text('resolved_at'),
});

export const assessments = sqliteTable('assessments', {
  ...baseColumns(),
  pathId: pathRef(),
  stepId: text('step_id').references(() => learningSteps.id, { onDelete: 'set null' }),
  gapId: text('gap_id').references(() => skillGaps.id, { onDelete: 'set null' }),
  question: text('question').notNull(),
  answer: text('answer'),
  score: integer('score'),
  feedback: text('feedback'),
  answeredAt: text('answered_at'),
});
