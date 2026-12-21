import { pgTable, text } from 'drizzle-orm/pg-core';

export const integrationProviders = ['google'] as const;
export type IntegrationProvider = (typeof integrationProviders)[number];

/** Connected accounts. `secret` is always sealed with SecretBox (never plain text). */
export const integrationAccounts = pgTable('integration_accounts', {
  provider: text('provider', { enum: integrationProviders }).primaryKey(),
  secret: text('secret').notNull(),
  scopes: text('scopes').notNull(),
  status: text('status', { enum: ['connected', 'error'] }).notNull(),
  lastError: text('last_error'),
  connectedAt: text('connected_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

/** OAuth authorisation in progress (state + sealed PKCE verifier), so it survives a restart. */
export const oauthPending = pgTable('oauth_pending', {
  provider: text('provider', { enum: integrationProviders }).primaryKey(),
  state: text('state').notNull(),
  verifier: text('verifier').notNull(),
  expiresAt: text('expires_at').notNull(),
});
