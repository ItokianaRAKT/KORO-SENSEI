import { pgTable, jsonb, text } from 'drizzle-orm/pg-core';
import { baseColumns } from '../../db/columns.js';
import type { SearchResult } from '../../research/types.js';

export const researchRuns = pgTable('research_runs', {
  ...baseColumns(),
  query: text('query').notNull(),
  provider: text('provider').notNull(),
  results: jsonb('results').$type<SearchResult[]>().notNull(),
  summary: text('summary').notNull(),
});
