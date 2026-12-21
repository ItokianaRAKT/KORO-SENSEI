import { createHash, randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Clock } from '../../core/clock.js';
import { UserError } from '../../core/errors.js';
import { first, type Db } from '../../db/client.js';
import type { AuditService } from '../../security/audit.js';
import type { SecretBox } from '../../security/secrets.js';
import { IntegrationError } from '../errors.js';
import type { HttpClient, HttpRequest } from '../http.js';
import { integrationAccounts, oauthPending } from '../schema.js';

export const GOOGLE_CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
export const GOOGLE_TASKS_SCOPE = 'https://www.googleapis.com/auth/tasks';
/** Minimal scopes: events of the owner's calendars, and Google Tasks. */
export const GOOGLE_SCOPES = [GOOGLE_CALENDAR_SCOPE, GOOGLE_TASKS_SCOPE];

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const PENDING_MS = 15 * 60_000;

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

interface TokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
}

export interface GoogleStatus {
  configured: boolean;
  connected: boolean;
  error?: string;
  scopes: string[];
  connectedAt?: string;
}

/**
 * OAuth 2.0 for Google (authorization code + PKCE, offline access). The refresh token is stored sealed;
 * access tokens stay in memory only. Without a public URL, the owner pastes the redirect URL (or code) back.
 */
export class GoogleAuth {
  private cached?: { token: string; expiresAt: number };

  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly http: HttpClient,
    private readonly audit: AuditService,
    private readonly config?: GoogleOAuthConfig,
    private readonly box?: SecretBox,
  ) {}

  /** Starts an authorisation and returns the URL the owner must open. */
  async start(): Promise<string> {
    const { config } = this.ready();
    const verifier = randomBytes(32).toString('base64url');
    const state = randomBytes(16).toString('base64url');
    const row = { state, verifier: this.ready().box.seal(verifier), expiresAt: new Date(this.clock.now().getTime() + PENDING_MS).toISOString() };
    await this.db.insert(oauthPending).values({ provider: 'google', ...row }).onConflictDoUpdate({ target: oauthPending.provider, set: row });
    const url = new URL(AUTH_URL);
    url.search = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      response_type: 'code',
      scope: GOOGLE_SCOPES.join(' '),
      state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'false',
    }).toString();
    return url.toString();
  }

  /** Finishes the authorisation from the pasted redirect URL (or the bare code). */
  async complete(pasted: string): Promise<GoogleStatus> {
    const { config, box } = this.ready();
    const { code, state, error } = parsePasted(pasted);
    if (error) throw new UserError(`Google a refusé l’autorisation (${error}).`);
    if (!code) throw new UserError('Colle l’adresse complète de la page de redirection (elle contient `code=`).');
    const pending = await this.db.select().from(oauthPending).where(eq(oauthPending.provider, 'google')).then(first);
    if (!pending || pending.expiresAt < this.clock.now().toISOString()) throw new UserError('Aucune connexion Google en cours ou elle a expiré : relance `/integrations connecter-google`.');
    if (state !== undefined && state !== pending.state) throw new UserError('Lien de redirection ne correspondant pas à la demande en cours (state invalide).');
    await this.db.delete(oauthPending).where(eq(oauthPending.provider, 'google')); // single use
    const t = await this.http.request<TokenResponse>({
      method: 'POST',
      url: TOKEN_URL,
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.redirectUri,
        grant_type: 'authorization_code',
        code_verifier: box.open(pending.verifier),
      }),
    });
    if (!t.refresh_token) throw new IntegrationError('Google', 'invalid', 'pas de jeton de rafraîchissement : retire l’accès de Kuro dans ton compte Google puis reconnecte');
    const scopes = (t.scope ?? '').split(' ').filter(Boolean);
    const missing = GOOGLE_SCOPES.filter((s) => !scopes.includes(s));
    const now = this.clock.now().toISOString();
    const row = { secret: box.seal(JSON.stringify({ refreshToken: t.refresh_token })), scopes: scopes.join(' '), status: 'connected' as const, lastError: null, connectedAt: now, updatedAt: now };
    await this.db.insert(integrationAccounts).values({ provider: 'google', ...row }).onConflictDoUpdate({ target: integrationAccounts.provider, set: row });
    this.cached = { token: t.access_token, expiresAt: this.clock.now().getTime() + t.expires_in * 1000 };
    await this.audit.record({ actor: 'user', action: 'integration_connect', targetType: 'integration', targetId: 'google', payload: { scopes }, result: 'ok' });
    const status = await this.status();
    return missing.length ? { ...status, error: `autorisations non accordées : ${missing.join(', ')}` } : status;
  }

  /** A valid access token, refreshed when needed. */
  async accessToken(): Promise<string> {
    const now = this.clock.now().getTime();
    if (this.cached && this.cached.expiresAt - 60_000 > now) return this.cached.token;
    const { config, box } = this.ready();
    const account = await this.account();
    if (!account) throw new IntegrationError('Google', 'not_configured', 'compte non connecté : `/integrations connecter-google`');
    if (account.status === 'error') throw new IntegrationError('Google', 'auth');
    const { refreshToken } = JSON.parse(box.open(account.secret)) as { refreshToken: string };
    try {
      const t = await this.http.request<TokenResponse>({
        method: 'POST',
        url: TOKEN_URL,
        body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' }),
      });
      this.cached = { token: t.access_token, expiresAt: now + t.expires_in * 1000 };
      if (box.isStale(account.secret)) await this.db.update(integrationAccounts).set({ secret: box.seal(JSON.stringify({ refreshToken })) }).where(eq(integrationAccounts.provider, 'google'));
      return t.access_token;
    } catch (err) {
      if (err instanceof IntegrationError && (err.detail === 'invalid_grant' || err.kind === 'auth')) {
        await this.db
          .update(integrationAccounts)
          .set({ status: 'error', lastError: 'invalid_grant', updatedAt: this.clock.now().toISOString() })
          .where(eq(integrationAccounts.provider, 'google'));
        throw new IntegrationError('Google', 'auth');
      }
      throw err;
    }
  }

  /** Calls a Google API with the owner's access token; a 401 refreshes the token once. */
  async request<T>(req: HttpRequest): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      const token = await this.accessToken();
      try {
        return await this.http.request<T>({ ...req, headers: { ...req.headers, authorization: `Bearer ${token}` } });
      } catch (err) {
        if (attempt === 1 && err instanceof IntegrationError && err.status === 401) {
          this.cached = undefined;
          continue;
        }
        throw err;
      }
    }
  }

  /** True when connected with the given scope granted. */
  async has(scope: string): Promise<boolean> {
    const s = await this.status();
    return s.connected && s.scopes.includes(scope);
  }

  /** Revokes the grant at Google (best effort) and deletes the stored credentials. */
  async disconnect(): Promise<boolean> {
    const account = await this.account();
    if (!account) return false;
    let revoked = true;
    try {
      const { refreshToken } = JSON.parse(this.ready().box.open(account.secret)) as { refreshToken: string };
      await this.http.request({ method: 'POST', url: REVOKE_URL, body: new URLSearchParams({ token: refreshToken }) });
    } catch {
      revoked = false; // already revoked, or Google unreachable: local credentials are deleted anyway
    }
    await this.db.delete(integrationAccounts).where(eq(integrationAccounts.provider, 'google'));
    this.cached = undefined;
    await this.audit.record({ actor: 'user', action: 'integration_disconnect', targetType: 'integration', targetId: 'google', payload: { revoked }, result: 'ok' });
    return revoked;
  }

  async status(): Promise<GoogleStatus> {
    const account = await this.account();
    return {
      configured: this.config !== undefined && this.box !== undefined,
      connected: account?.status === 'connected',
      error: account?.status === 'error' ? 'autorisation révoquée ou expirée' : undefined,
      scopes: account?.scopes.split(' ').filter(Boolean) ?? [],
      connectedAt: account?.connectedAt,
    };
  }

  private account() {
    return this.db.select().from(integrationAccounts).where(eq(integrationAccounts.provider, 'google')).then(first);
  }

  private ready(): { config: GoogleOAuthConfig; box: SecretBox } {
    if (!this.config) throw new IntegrationError('Google', 'not_configured', 'GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET requis');
    if (!this.box) throw new IntegrationError('Google', 'not_configured', 'ENCRYPTION_KEY requis pour stocker les jetons');
    return { config: this.config, box: this.box };
  }
}

function parsePasted(input: string): { code?: string; state?: string; error?: string } {
  const s = input.trim();
  if (!s.includes('=')) return { code: s || undefined };
  const query = s.includes('?') ? s.slice(s.indexOf('?') + 1) : s;
  const p = new URLSearchParams(query.split('#')[0]);
  return { code: p.get('code') ?? undefined, state: p.get('state') ?? undefined, error: p.get('error') ?? undefined };
}
