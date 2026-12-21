import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { baseColumns } from '../../db/columns.js';
import type { OutgoingMessage } from './notifier.js';

export const notificationStatuses = ['pending', 'sending', 'sent', 'failed'] as const;

export const notifications = sqliteTable(
  'notifications',
  {
    ...baseColumns(),
    dedupeKey: text('dedupe_key').notNull().unique(),
    kind: text('kind').notNull(),
    content: text('content').notNull(),
    confirmations: text('confirmations', { mode: 'json' }).$type<OutgoingMessage['confirmations']>(),
    status: text('status', { enum: notificationStatuses }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: text('next_attempt_at').notNull(),
    sentAt: text('sent_at'),
    transportId: text('transport_id'),
    error: text('error'),
  },
  (t) => [index('notifications_status_idx').on(t.status, t.nextAttemptAt)],
);
