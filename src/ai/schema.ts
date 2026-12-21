import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { baseColumns } from '../db/columns.js';
import { aiPurposes, type ToolCall } from './provider/types.js';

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

export const conversations = sqliteTable('conversations', {
  ...baseColumns(),
  channel: text('channel').notNull(),
  active: integer('active', { mode: 'boolean' }).notNull(),
});

export const messages = sqliteTable(
  'messages',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    at: text('at').notNull(),
    role: text('role', { enum: ['user', 'assistant', 'tool'] }).notNull(),
    content: text('content').notNull(),
    toolCalls: text('tool_calls', { mode: 'json' }).$type<ToolCall[]>(),
    toolCallId: text('tool_call_id'),
    toolName: text('tool_name'),
  },
  (t) => [index('messages_conversation_idx').on(t.conversationId, t.id)],
);
