import { boolean, pgTable, index, integer, jsonb, text } from 'drizzle-orm/pg-core';
import { baseColumns } from '../db/columns.js';
import { aiPurposes, type ToolCall } from './provider/types.js';

export const aiCalls = pgTable(
  'ai_calls',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    at: text('at').notNull(),
    purpose: text('purpose', { enum: aiPurposes }).notNull(),
    model: text('model').notNull(),
    tokensIn: integer('tokens_in').notNull(),
    tokensOut: integer('tokens_out').notNull(),
    error: text('error'),
  },
  (t) => [index('ai_calls_at_idx').on(t.at)],
);

export const conversations = pgTable('conversations', {
  ...baseColumns(),
  channel: text('channel').notNull(),
  active: boolean('active').notNull(),
});

export const messages = pgTable(
  'messages',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    at: text('at').notNull(),
    role: text('role', { enum: ['user', 'assistant', 'tool'] }).notNull(),
    content: text('content').notNull(),
    toolCalls: jsonb('tool_calls').$type<ToolCall[]>(),
    toolCallId: text('tool_call_id'),
    toolName: text('tool_name'),
  },
  (t) => [index('messages_conversation_idx').on(t.conversationId, t.id)],
);
