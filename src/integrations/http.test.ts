import { describe, expect, it } from 'vitest';
import { FakeFetch } from '../testing/http.js';
import { IntegrationError } from './errors.js';
import { collectPages, HttpClient } from './http.js';

function client(f: FakeFetch, waits: number[] = []) {
  return new HttpClient('Notion', { fetch: f.fetch, sleep: async (ms) => void waits.push(ms) });
}

describe('HttpClient', () => {
  it('retries 429 honouring Retry-After, then 5xx and network errors with backoff', async () => {
    const f = new FakeFetch().push({ status: 429, headers: { 'retry-after': '2' } }, { status: 503 }, new TypeError('fetch failed'), { json: { ok: 1 } });
    const waits: number[] = [];
    expect(await client(f, waits).request({ url: 'https://api.test/x', query: { a: 1, b: undefined } })).toEqual({ ok: 1 });
    expect(waits[0]).toBe(2000);
    expect(waits).toHaveLength(3);
    expect(f.requests[0]!.url).toBe('https://api.test/x?a=1');
  });

  it('normalises errors without leaking the response body', async () => {
    const f = new FakeFetch().push({ status: 403, json: { code: 'restricted_resource', message: 'secret page title' } });
    const err = await client(f).request({ url: 'https://api.test/x' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(IntegrationError);
    expect((err as IntegrationError).kind).toBe('forbidden');
    expect((err as Error).message).toBe('Notion : accès refusé (restricted_resource) — page non partagée avec l’intégration : dans Notion, menu … → Connexions → ajoute l’intégration');
    expect((err as Error).message).not.toContain('secret page title');
  });

  it('explains a Google 403 from its precise reason, not the generic status', async () => {
    const body = (reason: string) => ({ error: { code: 403, status: 'PERMISSION_DENIED', message: 'x', details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason }] } });
    const f = new FakeFetch().push({ status: 403, json: body('SERVICE_DISABLED') }, { status: 403, json: body('ACCESS_TOKEN_SCOPE_INSUFFICIENT') });
    const msg = async () => ((await client(f).request({ url: 'https://api.test/x' }).catch((e: unknown) => e)) as Error).message;
    expect(await msg()).toMatch(/\(SERVICE_DISABLED\) — l’API n’est pas activée/);
    expect(await msg()).toMatch(/\(ACCESS_TOKEN_SCOPE_INSUFFICIENT\) — autorisation incomplète/);
  });

  it('gives up after the last attempt and on a too-long Retry-After', async () => {
    const f = new FakeFetch().push({ status: 500 }, { status: 500 }, { status: 500 }, { status: 500 });
    await expect(client(f).request({ url: 'https://api.test/x' })).rejects.toMatchObject({ kind: 'unavailable' });
    const g = new FakeFetch().push({ status: 429, headers: { 'retry-after': '3600' } });
    await expect(client(g).request({ url: 'https://api.test/x' })).rejects.toMatchObject({ kind: 'rate_limited' });
  });

  it('sends forms and JSON bodies', async () => {
    const f = new FakeFetch().push({ json: {} }, { status: 204 });
    const c = client(f);
    await c.request({ method: 'POST', url: 'https://api.test/f', body: new URLSearchParams({ a: 'b c' }) });
    expect(await c.request({ method: 'PATCH', url: 'https://api.test/j', body: { a: 1 } })).toBeUndefined();
    expect(f.requests.map((r) => [r.headers['content-type'], r.body])).toEqual([
      ['application/x-www-form-urlencoded', 'a=b+c'],
      ['application/json', '{"a":1}'],
    ]);
  });

  it('collects pages up to a hard cap', async () => {
    const pages = [{ items: [1, 2], next: 'a' }, { items: [3], next: 'b' }, { items: [4] }];
    expect(await collectPages(async (c) => pages[c === undefined ? 0 : c === 'a' ? 1 : 2]!)).toEqual([1, 2, 3, 4]);
    expect(await collectPages(async () => ({ items: [0], next: 'again' }), 3)).toEqual([0, 0, 0]);
  });
});
