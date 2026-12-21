import { describe, expect, it } from 'vitest';
import { createTestKit } from '../../testing/kit.js';

const DAY = 86_400_000;
const structure = JSON.stringify({
  modules: [
    { title: 'Bases', steps: [{ title: 'Hiragana', content: 'Apprendre les 46 hiragana de base.' }, { title: 'Katakana', content: 'Apprendre les 46 katakana de base.' }] },
    { title: 'Grammaire', steps: [{ title: 'Particules', content: 'wa, ga, o, ni : rôles et exemples.' }] },
  ],
});

async function withPath() {
  const k = await createTestKit();
  k.ai.push(structure);
  const p = await k.learning.createPath({ subject: 'Japonais', goal: 'JLPT N5', level: 'beginner' });
  return { k, p };
}

describe('LearningService', () => {
  it('creates a structured path from the AI and walks through steps to completion', async () => {
    const { k, p } = await withPath();
    expect(k.ai.requests[0]).toMatchObject({ purpose: 'analysis', json: true });
    expect((await k.learning.steps(p.id)).map((s) => `${s.modulePosition}.${s.position} ${s.title}`)).toEqual(['1.1 Hiragana', '1.2 Katakana', '2.1 Particules']);
    expect((await k.learning.current(p.id)).step?.title).toBe('Hiragana');
    await k.learning.completeCurrent(p.id);
    await k.learning.completeCurrent(p.id);
    expect((await k.learning.list())[0]).toMatchObject({ done: 2, total: 3 });
    expect((await k.learning.completeCurrent(p.id)).pathDone).toBe(true);
    expect((await k.learning.find(p.id)).status).toBe('done');
    await expect(k.learning.completeCurrent(p.id)).rejects.toThrow(/terminé/);
  });

  it('rejects malformed AI structures without storing anything', async () => {
    const k = await createTestKit();
    k.ai.push(JSON.stringify({ modules: [] }), 'oops');
    await expect(k.learning.createPath({ subject: 'X', goal: 'Y', level: 'beginner' })).rejects.toThrow(/incomplète/);
    await expect(k.learning.createPath({ subject: 'X', goal: 'Y', level: 'beginner' })).rejects.toThrow(/illisible/);
    expect(await k.learning.list()).toEqual([]);
  });

  it('evaluates answers, records gaps and schedules spaced reviews until resolved', async () => {
    const { k, p } = await withPath();
    k.ai.push(JSON.stringify({ question: 'Quelle est la différence entre hiragana et katakana ?' }));
    const q = await k.learning.quiz(p.id);
    expect(q.stepId).toBe((await k.learning.current(p.id)).step?.id);
    k.ai.push(JSON.stringify({ score: 40, feedback: 'Incomplet.', gaps: [{ topic: 'Usage des katakana', severity: 2 }] }));
    const r = await k.learning.answer(q.id.slice(0, 8), 'Les deux sont pareils');
    expect(r).toMatchObject({ score: 40, newGaps: ['Usage des katakana'] });
    await expect(k.learning.answer(q.id, 'encore')).rejects.toThrow(/introuvable/); // answered once only
    expect(await k.learning.dueReviews()).toEqual([]);
    k.clock.advance(DAY);
    const [gap] = await k.learning.dueReviews();
    expect(gap).toMatchObject({ topic: 'Usage des katakana', subject: 'Japonais' });

    const intervals: number[] = [];
    for (let i = 0; i < 5; i++) {
      k.ai.push(JSON.stringify({ question: 'Révision ?' }), JSON.stringify({ score: 90, feedback: 'Bien.', gaps: [] }));
      const rq = await k.learning.quiz(p.id, gap!.id);
      await k.learning.answer(rq.id, 'Pour les mots étrangers');
      const g = (await k.learning.openGaps(p.id))[0];
      if (!g) break;
      intervals.push(g.intervalDays);
      k.clock.advance(g.intervalDays * DAY);
    }
    expect(intervals).toEqual([3, 7, 15, 31].slice(0, intervals.length));
    expect(await k.learning.openGaps(p.id)).toEqual([]);
  });

  it('a failed review resets the interval', async () => {
    const { k, p } = await withPath();
    k.ai.push(JSON.stringify({ question: 'Que signifie wa ?' }), JSON.stringify({ score: 10, feedback: 'Non.', gaps: [{ topic: 'Particule wa', severity: 3 }] }));
    await k.learning.answer((await k.learning.quiz(p.id)).id, 'x');
    const gap = (await k.learning.openGaps(p.id))[0]!;
    k.ai.push(JSON.stringify({ question: 'Et ga, alors ?' }), JSON.stringify({ score: 30, feedback: 'Non.', gaps: [{ topic: 'Particule wa', severity: 3 }] }));
    await k.learning.answer((await k.learning.quiz(p.id, gap.id)).id, 'y');
    expect(await k.learning.openGaps(p.id)).toEqual([expect.objectContaining({ id: gap.id, intervalDays: 1 })]);
  });

  it('paused paths have no due reviews', async () => {
    const { k, p } = await withPath();
    k.ai.push(JSON.stringify({ question: 'Que signifie wa ?' }), JSON.stringify({ score: 0, feedback: '', gaps: [{ topic: 'Particules', severity: 1 }] }));
    await k.learning.answer((await k.learning.quiz(p.id)).id, 'x');
    k.clock.advance(2 * DAY);
    await k.learning.setStatus(p.id, 'paused');
    expect(await k.learning.dueReviews()).toEqual([]);
  });
});
