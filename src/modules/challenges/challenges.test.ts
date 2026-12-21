import { describe, expect, it } from 'vitest';
import { createTestKit } from '../../testing/kit.js';

const gen = (title: string, difficulty = 2) => JSON.stringify({ title, description: 'Écrire un script qui fait X, vérifié par Y.', difficulty, estimateMin: 45 });
const evalJson = (score: number) => JSON.stringify({ score, feedback: score >= 50 ? 'Solide.' : 'Incomplet.' });

describe('ChallengeService', () => {
  it('generates, accepts and evaluates a challenge', async () => {
    const k = await createTestKit();
    k.ai.push(gen('Script de sauvegarde'));
    const c = await k.challenges.generate({ category: 'code', difficulty: 2 });
    expect(c).toMatchObject({ status: 'proposed', category: 'code', estimateMin: 45 });
    await k.challenges.accept(c.id);
    k.ai.push(evalJson(82));
    expect(await k.challenges.submit(c.id, 'Fait avec rsync et cron')).toMatchObject({ status: 'done', score: 82, feedback: 'Solide.' });
    await expect(k.challenges.submit(c.id, 'encore')).rejects.toThrow(/clos/);
  });

  it('uses the learning path context (current step and gaps)', async () => {
    const k = await createTestKit();
    k.ai.push(JSON.stringify({ modules: [{ title: 'M1', steps: [{ title: 'Boucles for', content: 'Itérer sur une liste.' }] }, { title: 'M2', steps: [{ title: 'Fonctions', content: 'Définir et appeler.' }] }] }));
    const path = await k.learning.createPath({ subject: 'Python', goal: 'Automatiser', level: 'beginner' });
    k.ai.push(gen('Compter les mots'));
    const c = await k.challenges.generate({ category: 'code', pathId: path.id.slice(0, 8) });
    expect(c.pathId).toBe(path.id);
    expect(k.ai.requests.at(-1)!.messages[0]!.content).toContain('Étape en cours : Boucles for');
  });

  it('computes statistics, success rate and streak', async () => {
    const k = await createTestKit();
    for (const [title, score] of [['Défi A', 30], ['Défi B', 70], ['Défi C', 90]] as const) {
      k.ai.push(gen(title), evalJson(score));
      const c = await k.challenges.generate({ category: title === 'Défi A' ? 'sport' : 'code' });
      k.clock.advance(60_000);
      await k.challenges.submit(c.id, 'compte rendu');
    }
    const c = await k.challenges.create({ category: 'lecture', title: 'Lire 1 chapitre', description: 'Résumer en 5 lignes.', difficulty: 1 });
    await k.challenges.skip(c.id);
    expect(await k.challenges.stats()).toMatchObject({ total: 3, done: 2, successRate: 67, averageScore: 63, streak: 2 });
    expect((await k.challenges.stats()).categories).toContainEqual({ category: 'code', done: 2, failed: 0, averageScore: 80 });
    await expect(k.challenges.skip(c.id)).rejects.toThrow(/clos/);
  });

  it('the AI can generate and submit through tools', async () => {
    const k = await createTestKit();
    k.ai.push({ toolCalls: [{ name: 'challenge_generate', args: { category: 'sport' } }] }, gen('20 pompes'), 'Voici ton défi.');
    await k.orchestrator.handle('dm', 'donne-moi un défi sportif');
    expect((await k.challenges.list())[0]?.title).toBe('20 pompes');
  });
});
