import { describe, expect, it } from 'vitest';
import { createTestKit } from '../../testing/kit.js';
import { GoogleCalendar } from './calendar.js';
import { GOOGLE_SCOPES } from './oauth.js';

const env = { GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 's', ENCRYPTION_KEY: Buffer.alloc(32, 5).toString('base64') };

async function setup() {
  const k = await createTestKit(undefined, env);
  await k.google.start();
  k.fakeFetch.push({ json: { access_token: 'at-1', expires_in: 3600, refresh_token: 'rt', scope: GOOGLE_SCOPES.join(' ') } });
  await k.google.complete('code');
  k.fakeFetch.requests.length = 0;
  return { k, cal: new GoogleCalendar(k.google, k.tz) };
}

describe('GoogleCalendar adapter', () => {
  it('lists every page of expanded events, skips cancelled ones and reads all-day dates in local time', async () => {
    const { k, cal } = await setup();
    k.fakeFetch.push(
      { json: { items: [{ id: 'a', etag: '"1"', summary: 'Dentiste', start: { dateTime: '2026-12-21T07:00:00Z' }, end: { dateTime: '2026-12-21T08:00:00Z' } }], nextPageToken: 'p2' } },
      { json: { items: [{ id: 'b', status: 'cancelled', start: { date: '2026-12-21' }, end: { date: '2026-12-22' } }, { id: 'c', start: { date: '2026-12-21' }, end: { date: '2026-12-22' } }] } },
    );
    const events = await cal.list(new Date('2026-12-20T21:00:00Z'), new Date('2026-12-21T21:00:00Z'));
    expect(events.map((e) => [e.id, e.title, e.allDay, e.start.toISOString()])).toEqual([
      ['a', 'Dentiste', false, '2026-12-21T07:00:00.000Z'],
      ['c', '(sans titre)', true, '2026-12-20T21:00:00.000Z'],
    ]);
    const [p1, p2] = k.fakeFetch.requests.map((r) => new URL(r.url));
    expect(p1!.searchParams.get('singleEvents')).toBe('true');
    expect(p1!.searchParams.get('timeMin')).toBe('2026-12-20T21:00:00.000Z');
    expect(p2!.searchParams.get('pageToken')).toBe('p2');
    expect(k.fakeFetch.requests[0]!.headers.authorization).toBe('Bearer at-1');
  });

  it('creates with the owner time zone and updates with If-Match; a stale etag is a conflict', async () => {
    const { k, cal } = await setup();
    const ev = { id: 'n', etag: '"2"', summary: 'Cours', start: { dateTime: '2026-12-22T06:00:00Z' }, end: { dateTime: '2026-12-22T07:00:00Z' } };
    k.fakeFetch.push({ json: ev }, { json: ev }, { status: 412, json: { error: { status: 'FAILED_PRECONDITION' } } });
    await cal.create({ title: 'Cours', start: new Date('2026-12-22T06:00:00Z'), end: new Date('2026-12-22T07:00:00Z') });
    expect(JSON.parse(k.fakeFetch.requests[0]!.body!)).toEqual({
      summary: 'Cours',
      start: { dateTime: '2026-12-22T06:00:00.000Z', timeZone: 'Indian/Antananarivo' },
      end: { dateTime: '2026-12-22T07:00:00.000Z', timeZone: 'Indian/Antananarivo' },
    });
    await cal.update('n', { title: 'Cours de piano' }, '"2"');
    expect(k.fakeFetch.requests[1]).toMatchObject({ method: 'PATCH', headers: { 'if-match': '"2"' } });
    await expect(cal.update('n', { title: 'x' }, '"1"')).rejects.toMatchObject({ kind: 'conflict' });
  });

  it('refreshes the access token once on a 401', async () => {
    const { k, cal } = await setup();
    k.fakeFetch.push({ status: 401, json: { error: { status: 'UNAUTHENTICATED' } } }, { json: { access_token: 'at-2', expires_in: 3600 } }, { status: 204 });
    await cal.delete('x');
    expect(k.fakeFetch.requests.map((r) => r.headers.authorization ?? 'token')).toEqual(['Bearer at-1', 'token', 'Bearer at-2']);
  });
});
