import { jsonb, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { baseColumns } from '../../db/columns.js';

export const reviewPeriods = ['week', 'month'] as const;
export type ReviewPeriod = (typeof reviewPeriods)[number];

export interface ReviewStats {
  tasksDone: number;
  tasksCreated: number;
  tasksOverdue: number;
  commitmentsKept: number;
  commitmentsLate: number;
  habits: { title: string; logged: number }[];
  goals: { title: string; done: number; total: number }[];
  projectsActive: string[];
  projectsIdle: string[];
}

export interface Retrospective {
  wentWell: string;
  toImprove: string;
  nextFocus: string;
}

/** One review per period (week starting Monday, month starting on the 1st), with the owner's retrospective. */
export const reviews = pgTable(
  'reviews',
  {
    ...baseColumns(),
    period: text('period', { enum: reviewPeriods }).notNull(),
    /** Local date of the first day of the period. */
    periodStart: text('period_start').notNull(),
    stats: jsonb('stats').$type<ReviewStats>().notNull(),
    content: text('content').notNull(),
    retro: jsonb('retro').$type<Retrospective>(),
  },
  (t) => [uniqueIndex('reviews_period_idx').on(t.period, t.periodStart)],
);
