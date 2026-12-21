import { boolean, pgTable, integer, uniqueIndex, text } from 'drizzle-orm/pg-core';
import { baseColumns } from '../../db/columns.js';

export const watchFrequencies = ['daily', 'weekly'] as const;
export type WatchFrequency = (typeof watchFrequencies)[number];

export const watchTopics = pgTable('watch_topics', {
  ...baseColumns(),
  query: text('query').notNull(),
  frequency: text('frequency', { enum: watchFrequencies }).notNull(),
  hour: integer('hour').notNull(),
  active: boolean('active').notNull(),
  lastRunAt: text('last_run_at'),
});

export const watchHits = pgTable(
  'watch_hits',
  {
    ...baseColumns(),
    topicId: text('topic_id')
      .notNull()
      .references(() => watchTopics.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    title: text('title').notNull(),
    notified: boolean('notified').notNull(),
  },
  (t) => [uniqueIndex('watch_hits_topic_url_idx').on(t.topicId, t.url)],
);
