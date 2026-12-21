import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { baseColumns } from '../../db/columns.js';
import { learningPaths } from '../learning/schema.js';

export const challengeStatuses = ['proposed', 'accepted', 'done', 'failed', 'skipped'] as const;
export type ChallengeStatus = (typeof challengeStatuses)[number];

export const challenges = sqliteTable('challenges', {
  ...baseColumns(),
  category: text('category').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  difficulty: integer('difficulty').notNull(),
  estimateMin: integer('estimate_min'),
  dueAt: text('due_at'),
  status: text('status', { enum: challengeStatuses }).notNull(),
  result: text('result'),
  score: integer('score'),
  feedback: text('feedback'),
  completedAt: text('completed_at'),
  pathId: text('path_id').references(() => learningPaths.id, { onDelete: 'set null' }),
});
