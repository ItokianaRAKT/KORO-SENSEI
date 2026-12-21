import { pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';

/** Internal task ↔ external task. Internal tasks stay the source of truth; this is only the mapping. */
export const externalLinks = pgTable(
  'external_links',
  {
    provider: text('provider', { enum: ['google_tasks'] }).notNull(),
    entityId: text('entity_id').notNull(),
    externalId: text('external_id').notNull(),
    /** Remote `updated` at the last sync. */
    remoteUpdatedAt: text('remote_updated_at').notNull(),
    /** Internal `updated_at` at the last sync. */
    localUpdatedAt: text('local_updated_at').notNull(),
    syncedAt: text('synced_at').notNull(),
  },
  (t) => [uniqueIndex('external_links_entity_idx').on(t.provider, t.entityId), uniqueIndex('external_links_external_idx').on(t.provider, t.externalId)],
);
