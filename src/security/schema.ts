import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { baseColumns } from '../db/columns.js';

export const permissionLevels = ['auto', 'propose', 'confirm'] as const;
export type PermissionLevel = (typeof permissionLevels)[number];

export const permissions = sqliteTable('permissions', {
  capability: text('capability').primaryKey(),
  level: text('level', { enum: permissionLevels }).notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const auditLog = sqliteTable(
  'audit_log',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    at: text('at').notNull(),
    actor: text('actor', { enum: ['user', 'kuro', 'system'] }).notNull(),
    action: text('action').notNull(),
    capability: text('capability'),
    targetType: text('target_type'),
    targetId: text('target_id'),
    payload: text('payload', { mode: 'json' }),
    result: text('result', { enum: ['ok', 'denied', 'pending', 'error'] }).notNull(),
  },
  (t) => [index('audit_log_at_idx').on(t.at)],
);

export const pendingConfirmations = sqliteTable('pending_confirmations', {
  ...baseColumns(),
  action: text('action').notNull(),
  capability: text('capability').notNull(),
  summary: text('summary').notNull(),
  payload: text('payload', { mode: 'json' }).notNull(),
  status: text('status', { enum: ['pending', 'approved', 'rejected', 'expired'] }).notNull(),
  expiresAt: text('expires_at').notNull(),
});
