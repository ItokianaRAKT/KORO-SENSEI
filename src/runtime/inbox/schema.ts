import { pgTable, text } from 'drizzle-orm/pg-core';

/** Incoming events already taken by a process (e.g. Discord message ids), kept 7 days. */
export const processedEvents = pgTable('processed_events', {
  key: text('key').primaryKey(),
  at: text('at').notNull(),
});
