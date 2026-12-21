import { blob, index, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { baseColumns } from '../../db/columns.js';

export const knowledgeTypes = ['note', 'idea', 'concept', 'resource', 'link', 'summary'] as const;
export type KnowledgeType = (typeof knowledgeTypes)[number];

export const knowledgeItems = sqliteTable(
  'knowledge_items',
  {
    ...baseColumns(),
    type: text('type', { enum: knowledgeTypes }).notNull(),
    title: text('title').notNull(),
    body: text('body').notNull().default(''),
    url: text('url'),
    category: text('category'),
    projectId: text('project_id'),
    learningPathId: text('learning_path_id'),
    deletedAt: text('deleted_at'),
    embedding: blob('embedding', { mode: 'buffer' }),
    embeddingModel: text('embedding_model'),
  },
  (t) => [index('knowledge_project_idx').on(t.projectId), index('knowledge_url_idx').on(t.url)],
);

export const tags = sqliteTable('tags', {
  id: text('id').primaryKey(),
  name: text('name').notNull().unique(),
});

export const knowledgeTags = sqliteTable(
  'knowledge_tags',
  {
    itemId: text('item_id')
      .notNull()
      .references(() => knowledgeItems.id, { onDelete: 'cascade' }),
    tagId: text('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.tagId] })],
);
