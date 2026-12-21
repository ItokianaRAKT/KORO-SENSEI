import { customType, text } from 'drizzle-orm/pg-core';

/**
 * Common columns: text id + ISO UTC timestamps (set by services from the Clock).
 * Timestamps stay ISO-8601 text (always `toISOString()`, so lexicographic order = time order):
 * one representation across drivers, no timezone conversion by the database.
 */
export const baseColumns = () => ({
  id: text('id').primaryKey(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

/** Binary column (embeddings). node-postgres returns Buffer, PGlite Uint8Array. */
export const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({ dataType: () => 'bytea' });
