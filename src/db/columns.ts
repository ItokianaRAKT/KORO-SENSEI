import { text } from 'drizzle-orm/sqlite-core';

/** Common columns: text id + ISO UTC timestamps (set by services from the Clock). */
export const baseColumns = () => ({
  id: text('id').primaryKey(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});
