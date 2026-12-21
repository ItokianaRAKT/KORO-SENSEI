import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { baseColumns } from '../../db/columns.js';

export const watchFrequencies = ['daily', 'weekly'] as const;
export type WatchFrequency = (typeof watchFrequencies)[number];

export const watchTopics = sqliteTable('watch_topics', {
  ...baseColumns(),
  query: text('query').notNull(),
  frequency: text('frequency', { enum: watchFrequencies }).notNull(),
  hour: integer('hour').notNull(),
  active: integer('active', { mode: 'boolean' }).notNull(),
  lastRunAt: text('last_run_at'),
});

export const watchHits = sqliteTable(
  'watch_hits',
  {
    ...baseColumns(),
    topicId: text('topic_id')
      .notNull()
      .references(() => watchTopics.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    title: text('title').notNull(),
    notified: integer('notified', { mode: 'boolean' }).notNull(),
  },
  (t) => [uniqueIndex('watch_hits_topic_url_idx').on(t.topicId, t.url)],
);
