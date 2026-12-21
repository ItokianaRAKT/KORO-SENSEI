import { describe, expect, it } from 'vitest';
import { createTestKit } from '../../testing/kit.js';
import { ResearchService } from '../research/service.js';
import { Scheduler } from '../../runtime/jobs/scheduler.js';
import { WatchService } from './service.js';

const H = 3_600_000;
const hit = (n: number) => ({ title: `Article ${n}`, url: `https://news.dev/${n}`, content: `Contenu ${n}` });

describe('WatchService', () => {
  it('runs on schedule and notifies only new URLs', async () => {
    const k = await createTestKit(); // Mon 08:00
    await k.watch.create({ query: 'TypeScript 7', frequency: 'daily', hour: 9 });
    k.fakeSearch.push([hit(1), hit(2)], [hit(2), hit(3)], [hit(3)]);
    k.ai.push('Deux annonces [1][2].', 'Une nouveauté [1].');
    for (let i = 0; i < 49; i++) await k.advance(H); // 09:00 Mon, Tue, Wed
    const watchMsgs = k.notifier.delivered.map((d) => d.content);
    expect(watchMsgs).toHaveLength(2);
    expect(watchMsgs[0]).toMatch(/Veille « TypeScript 7 »\*\* — 2 nouveauté\(s\)/);
    expect(watchMsgs[1]).toContain('[1] Article 3 — https://news.dev/3');
    expect(watchMsgs[1]).not.toContain('Article 2');
    expect(k.fakeSearch.queries).toEqual(['TypeScript 7', 'TypeScript 7', 'TypeScript 7']);
  });

  it('paused topics do not run; resumed ones do; deletion cancels the job', async () => {
    const k = await createTestKit();
    const t = await k.watch.create({ query: 'Rust', frequency: 'daily', hour: 9 });
    await k.watch.setActive(t.id, false);
    await k.advance(2 * H);
    expect(k.fakeSearch.queries).toEqual([]);
    await k.watch.setActive(t.id, true);
    await k.advance(24 * H);
    expect(k.fakeSearch.queries).toEqual(['Rust']);
    await k.watch.delete(t.id);
    expect((await k.scheduler.get(`watch:${t.id}`))?.status).toBe('cancelled');
  });

  it('requires a configured search provider', async () => {
    const k = await createTestKit();
    const none = new WatchService(k.db, k.clock, new Scheduler(k.db, k.clock, k.tz, k.logger), new ResearchService(k.db, k.clock, k.llm, undefined), k.notifications, k.logger);
    await expect(none.create({ query: 'x', frequency: 'daily' })).rejects.toThrow(/TAVILY_API_KEY/);
  });
});
