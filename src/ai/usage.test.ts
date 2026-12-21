import { describe, expect, it } from 'vitest';
import { FakeClock } from '../core/clock.js';
import { TimeZone } from '../core/time.js';
import { FakeEmbedder, FakeLLM } from '../testing/ai.js';
import { createTestDb } from '../testing/db.js';
import { cosine, fromBlob, toBlob } from './provider/vectors.js';
import { AiUsage, TrackedEmbedder, TrackedLLM } from './usage.js';

const tz = new TimeZone('Indian/Antananarivo');

describe('AI usage tracking', () => {
  it('records calls and blocks once the local-day budget is spent', async () => {
    const clock = new FakeClock('2026-12-21T05:00:00Z'); // 08:00 local
    const usage = new AiUsage((await createTestDb()), clock, tz, 30);
    const llm = new TrackedLLM(new FakeLLM(['a', 'b', 'c']), usage);
    await llm.complete({ purpose: 'chat', messages: [] });
    await llm.complete({ purpose: 'chat', messages: [] });
    expect(await usage.usedToday()).toEqual({ calls: 2, tokens: 30, errors: 0 });
    await expect(llm.complete({ purpose: 'chat', messages: [] })).rejects.toMatchObject({ kind: 'budget' });
    clock.set('2026-12-21T21:00:00Z'); // 00:00 local next day
    await expect(llm.complete({ purpose: 'chat', messages: [] })).resolves.toMatchObject({ text: 'c' });
  });

  it('records failures without counting tokens', async () => {
    const usage = new AiUsage((await createTestDb()), new FakeClock('2026-12-21T05:00:00Z'), tz, 0);
    const llm = new TrackedLLM(new FakeLLM([]), usage);
    await expect(llm.complete({ purpose: 'analysis', messages: [] })).rejects.toThrow();
    expect(await usage.usedToday()).toEqual({ calls: 1, tokens: 0, errors: 1 });
    expect(await usage.remainingToday()).toBe(Infinity);
  });

  it('tracks embeddings with an estimate', async () => {
    const usage = new AiUsage((await createTestDb()), new FakeClock('2026-12-21T05:00:00Z'), tz, 0);
    const emb = new TrackedEmbedder(new FakeEmbedder(), usage);
    const [a, b, c] = await emb.embed(['apprendre le japonais', 'cours de japonais', 'réparer le vélo'], 'document');
    expect(cosine(a!, b!)).toBeGreaterThan(cosine(a!, c!));
    expect(fromBlob(toBlob(a!))).toEqual(a);
    expect((await usage.usedToday()).calls).toBe(1);
  });
});
