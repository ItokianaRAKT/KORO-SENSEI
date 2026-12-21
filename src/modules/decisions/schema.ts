import { sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { baseColumns } from '../../db/columns.js';

export interface OptionAnalysis {
  name: string;
  pros: string[];
  cons: string[];
  risks: string[];
  score: number;
}

export interface DecisionAnalysis {
  options: OptionAnalysis[];
  recommendation: string;
  reasoning: string;
  sources?: string[];
}

export const decisionStatuses = ['open', 'decided', 'reviewed'] as const;

export const decisions = sqliteTable('decisions', {
  ...baseColumns(),
  question: text('question').notNull(),
  options: text('options', { mode: 'json' }).$type<string[]>().notNull(),
  analysis: text('analysis', { mode: 'json' }).$type<DecisionAnalysis>(),
  choice: text('choice'),
  reasons: text('reasons'),
  reviewAt: text('review_at'),
  outcome: text('outcome'),
  status: text('status', { enum: decisionStatuses }).notNull(),
});
