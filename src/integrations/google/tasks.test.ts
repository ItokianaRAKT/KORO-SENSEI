import { describe, expect, it } from 'vitest';
import { createTestKit } from '../../testing/kit.js';
import { GOOGLE_SCOPES } from './oauth.js';
import { GoogleTasks } from './tasks.js';

const env = { GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 's', ENCRYPTION_KEY: Buffer.alloc(32, 9).toString('base64') };

async function setup() {
  const k = await createTestKit(undefined, env);
  await k.google.start();
  k.fakeFetch.push({ json: { access_token: 'at', expires_in: 3600, refresh_token: 'rt', scope: GOOGLE_SCOPES.join(' ') } });
  await k.google.complete('code');
  k.fakeFetch.requests.length = 0;
  return { k, gt: new GoogleTasks(k.google) };
}

describe('GoogleTasks adapter', () => {
  it('finds or creates the dedicated list', async () => {
    const { k, gt } = await setup();
    k.fakeFetch.push({ json: { items: [{ id: 'l1', title: 'Mes tâches' }] } }, { json: { id: 'l2' } }, { json: { items: [{ id: 'l2', title: 'Koro-sensei' }] } });
    expect(await gt.ensureList('Koro-sensei')).toBe('l2');
    expect(JSON.parse(k.fakeFetch.requests[1]!.body!)).toEqual({ title: 'Koro-sensei' });
    expect(await gt.ensureList('Koro-sensei')).toBe('l2');
    expect(k.fakeFetch.requests).toHaveLength(3);
  });

  it('reads changes including completed and deleted tasks, and writes due dates and status', async () => {
    const { k, gt } = await setup();
    k.fakeFetch.push(
      { json: { items: [{ id: 't1', title: 'Pain', status: 'completed', due: '2026-12-22T00:00:00.000Z', updated: '2026-12-21T05:00:00.000Z' }, { id: 't2', deleted: true, updated: '2026-12-21T05:01:00.000Z' }] } },
      { json: { id: 't3', title: 'A', status: 'needsAction', updated: 'u' } },
    );
    expect(await gt.changes('l', '2026-12-20T00:00:00.000Z')).toEqual([
      { id: 't1', title: 'Pain', notes: '', due: '2026-12-22', completed: true, deleted: false, updated: '2026-12-21T05:00:00.000Z' },
      { id: 't2', title: '', notes: '', due: undefined, completed: false, deleted: true, updated: '2026-12-21T05:01:00.000Z' },
    ]);
    const q = new URL(k.fakeFetch.requests[0]!.url).searchParams;
    expect([q.get('showDeleted'), q.get('showHidden'), q.get('updatedMin')]).toEqual(['true', 'true', '2026-12-20T00:00:00.000Z']);
    await gt.patch('l', 't3', { title: 'A', notes: '', completed: false });
    expect(k.fakeFetch.requests[1]!.method).toBe('PATCH');
    expect(JSON.parse(k.fakeFetch.requests[1]!.body!)).toEqual({ title: 'A', notes: '', due: null, status: 'needsAction', completed: null });
  });
});
