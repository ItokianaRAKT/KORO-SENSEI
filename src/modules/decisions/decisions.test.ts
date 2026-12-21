import { describe, expect, it } from 'vitest';
import { createTestKit } from '../../testing/kit.js';

const analysis = JSON.stringify({
  options: [
    { name: 'Freelance', pros: ['Liberté'], cons: ['Revenus irréguliers'], risks: ['Isolement'], score: 6 },
    { name: 'CDI', pros: ['Stabilité'], cons: ['Moins flexible'], risks: [], score: 8 },
  ],
  recommendation: 'CDI',
  reasoning: 'Ta priorité déclarée est la stabilité.',
});

describe('DecisionService', () => {
  it('analyses with personal context, records the choice and asks for a review later', async () => {
    const k = await createTestKit();
    await k.memory.remember({ kind: 'preference', content: 'Il privilégie la stabilité financière.', importance: 5, source: 'explicit' });
    k.ai.push(analysis);
    const d = await k.decisions.analyze({ question: 'Freelance ou CDI ?', options: ['Freelance', 'CDI'] });
    expect(k.ai.requests[0]!.messages[0]!.content).toContain('stabilité financière');
    expect(k.decisions.describe(d)).toMatch(/\*\*CDI\*\* — 8\/10[\s\S]*\*\*Freelance\*\* — 6\/10/);
    await k.decisions.decide(d.id, { choice: 'CDI', reasons: 'Stabilité', reviewAt: k.tz.atLocal('2026-12-22', 10) });
    await expect(k.decisions.decide(d.id, { choice: 'x' })).rejects.toThrow(/déjà prise/);
    for (let i = 0; i < 27; i++) await k.advance(3_600_000);
    expect(k.notifier.delivered[0]?.content).toContain('Bilan de décision « Freelance ou CDI ? »');
    expect((await k.decisions.review(d.id, 'Très satisfait')).status).toBe('reviewed');
    expect(await k.decisions.list()).toEqual([]);
  });

  it('includes web research as untrusted data when requested', async () => {
    const k = await createTestKit();
    k.fakeSearch.push([{ title: 'Salaires', url: 'https://s.dev', content: 'Le freelance gagne X.' }]);
    k.ai.push(analysis);
    const d = await k.decisions.analyze({ question: 'Freelance ou CDI ?', options: ['Freelance', 'CDI'], withResearch: true });
    expect(k.ai.requests[0]!.messages[0]!.content).toMatch(/<untrusted>[\s\S]*Le freelance gagne X[\s\S]*<\/untrusted>/);
    expect(d.analysis?.sources).toEqual(['https://s.dev']);
  });

  it('validates inputs', async () => {
    const k = await createTestKit();
    await expect(k.decisions.analyze({ question: 'x', options: ['seule'] })).rejects.toThrow(/deux options/);
    k.ai.push(analysis);
    const d = await k.decisions.analyze({ question: 'x', options: ['a', 'b'] });
    await expect(k.decisions.review(d.id, 'ok')).rejects.toThrow(/prise/);
  });
});
