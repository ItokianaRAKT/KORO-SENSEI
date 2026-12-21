import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { aiPurposes } from './provider/types.js';

export const aiCalls = sqliteTable(
  'ai_calls',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    at: text('at').notNull(),
    purpose: text('purpose', { enum: aiPurposes }).notNull(),
    model: text('model').notNull(),
    tokensIn: integer('tokens_in').notNull(),
    tokensOut: integer('tokens_out').notNull(),
    error: text('error'),
  },
  (t) => [index('ai_calls_at_idx').on(t.at)],
);
