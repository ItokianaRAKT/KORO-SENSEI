import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createTestKit } from '../../testing/kit.js';
import { integrationAccounts } from '../schema.js';
import { GOOGLE_SCOPES } from './oauth.js';

const env = { GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'csecret', ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') };
const granted = { access_token: 'at-1', expires_in: 3600, refresh_token: 'rt-secret', scope: GOOGLE_SCOPES.join(' ') };

async function connected() {
  const k = await createTestKit(undefined, env);
  const url = new URL(await k.google.start());
  k.fakeFetch.push({ json: granted });
  await k.google.complete(`http://127.0.0.1:53682/?state=${url.searchParams.get('state')}&code=c0de&scope=x`);
  return { k, url };
}

describe('GoogleAuth', () => {
  it('authorises with PKCE and stores only a sealed refresh token', async () => {
    const { k, url } = await connected();
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('scope')).toBe(GOOGLE_SCOPES.join(' '));
    const body = new URLSearchParams(k.fakeFetch.requests[0]!.body);
    expect(body.get('code')).toBe('c0de');
    expect(createHash('sha256').update(body.get('code_verifier')!).digest('base64url')).toBe(url.searchParams.get('code_challenge'));
    const [row] = await k.db.select().from(integrationAccounts);
    expect(row!.secret).not.toContain('rt-secret');
    expect(await k.google.status()).toMatchObject({ configured: true, connected: true });
    expect(await k.google.accessToken()).toBe('at-1'); // cached, no request
    expect(k.fakeFetch.requests).toHaveLength(1);
  });

  it('refreshes expired access tokens; a revoked grant marks the account and asks to reconnect', async () => {
    const { k } = await connected();
    k.clock.advance(3600_000);
    k.fakeFetch.push({ json: { access_token: 'at-2', expires_in: 3600 } });
    expect(await k.google.accessToken()).toBe('at-2');
    expect(new URLSearchParams(k.fakeFetch.requests[1]!.body).get('refresh_token')).toBe('rt-secret');
    k.clock.advance(3600_000);
    k.fakeFetch.push({ status: 400, json: { error: 'invalid_grant' } });
    await expect(k.google.accessToken()).rejects.toMatchObject({ kind: 'auth' });
    expect((await k.google.status()).error).toMatch(/révoquée/);
    await expect(k.google.accessToken()).rejects.toMatchObject({ kind: 'auth' }); // no new request
    expect(k.fakeFetch.requests).toHaveLength(3);
  });

  it('rejects a foreign state, a reused or expired authorisation, and works without a public URL from the bare code', async () => {
    const k = await createTestKit(undefined, env);
    await k.google.start();
    await expect(k.google.complete('http://127.0.0.1:53682/?state=other&code=x')).rejects.toThrow(/state invalide/);
    k.fakeFetch.push({ json: granted });
    await k.google.complete('c0de');
    await expect(k.google.complete('c0de')).rejects.toThrow(/Aucune connexion Google en cours/);
    await k.google.start();
    k.clock.advance(16 * 60_000);
    await expect(k.google.complete('c0de')).rejects.toThrow(/expiré/);
    await expect(k.google.complete('http://127.0.0.1:53682/?error=access_denied')).rejects.toThrow(/access_denied/);
  });

  it('disconnects: revokes at Google and deletes the credentials even if revocation fails', async () => {
    const { k } = await connected();
    k.fakeFetch.push({ status: 400, json: { error: 'invalid_token' } });
    expect(await k.google.disconnect()).toBe(false);
    expect(new URLSearchParams(k.fakeFetch.requests[1]!.body).get('token')).toBe('rt-secret');
    expect(await k.db.select().from(integrationAccounts)).toHaveLength(0);
    expect((await k.audit.recent()).map((a) => a.action)).toEqual(['integration_disconnect', 'integration_connect']);
  });

  it('refuses to start without client credentials or encryption key', async () => {
    const k = await createTestKit(undefined, { GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 's' });
    await expect(k.google.start()).rejects.toThrow(/ENCRYPTION_KEY/);
    const none = await createTestKit();
    await expect(none.google.start()).rejects.toThrow(/GOOGLE_CLIENT_ID/);
    expect(await none.google.status()).toMatchObject({ configured: false, connected: false });
  });
});
