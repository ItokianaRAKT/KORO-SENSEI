import { blob, index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { baseColumns } from '../../db/columns.js';

export const memoryKinds = ['profile', 'preference', 'ambition', 'event', 'skill', 'difficulty', 'project_info', 'other'] as const;
export type MemoryKind = (typeof memoryKinds)[number];

export const memories = sqliteTable(
  'memories',
  {
    ...baseColumns(),
    kind: text('kind', { enum: memoryKinds }).notNull(),
    content: text('content').notNull(),
    importance: integer('importance').notNull(),
    source: text('source', { enum: ['conversation', 'explicit', 'inferred'] }).notNull(),
    sourceRef: text('source_ref'),
    supersededBy: text('superseded_by'),
    deletedAt: text('deleted_at'),
    embedding: blob('embedding', { mode: 'buffer' }),
    embeddingModel: text('embedding_model'),
  },
  (t) => [index('memories_active_idx').on(t.deletedAt, t.supersededBy)],
);
