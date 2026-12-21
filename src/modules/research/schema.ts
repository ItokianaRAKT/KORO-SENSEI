import { sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { baseColumns } from '../../db/columns.js';
import type { SearchResult } from '../../research/types.js';

export const researchRuns = sqliteTable('research_runs', {
  ...baseColumns(),
  query: text('query').notNull(),
  provider: text('provider').notNull(),
  results: text('results', { mode: 'json' }).$type<SearchResult[]>().notNull(),
  summary: text('summary').notNull(),
});
