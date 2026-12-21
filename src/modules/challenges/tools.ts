import { z } from 'zod';
import { defineTool } from '../../ai/tools.js';
import { shortId } from '../../core/ids.js';
import type { Challenge, ChallengeService } from './service.js';

const view = (c: Challenge) => ({
  id: shortId(c.id),
  title: c.title,
  description: c.description,
  category: c.category,
  difficulty: c.difficulty,
  estimateMin: c.estimateMin,
  status: c.status,
  score: c.score,
});

export function challengeTools(challenges: ChallengeService) {
  return [
    defineTool({
      name: 'challenge_generate',
      description: 'Génère un défi adapté (catégorie libre, ou lié à un parcours d’apprentissage via pathId).',
      capability: 'challenge.write',
      defaultLevel: 'auto',
      schema: z.object({ category: z.string(), difficulty: z.number().int().min(1).max(5).optional(), pathId: z.string().optional() }),
      summary: (a) => `Générer un défi (${a.category})`,
      run: async (a) => view(await challenges.generate(a)),
    }),
    defineTool({
      name: 'challenge_list',
      description: 'Défis en cours et statistiques.',
      capability: 'challenge.read',
      defaultLevel: 'auto',
      schema: z.object({}),
      summary: () => 'Lister les défis',
      run: async () => ({ open: (await challenges.list()).map(view), stats: await challenges.stats() }),
    }),
    defineTool({
      name: 'challenge_update',
      description: 'Accepte ou passe un défi.',
      capability: 'challenge.write',
      defaultLevel: 'auto',
      schema: z.object({ id: z.string(), action: z.enum(['accept', 'skip']) }),
      summary: (a) => `${a.action === 'accept' ? 'Accepter' : 'Passer'} le défi ${a.id}`,
      run: async (a) => view(a.action === 'accept' ? await challenges.accept(a.id) : await challenges.skip(a.id)),
    }),
    defineTool({
      name: 'challenge_submit',
      description: 'Soumet le compte rendu du propriétaire pour évaluation du défi.',
      capability: 'challenge.write',
      defaultLevel: 'auto',
      schema: z.object({ id: z.string(), result: z.string() }),
      summary: (a) => `Évaluer le défi ${a.id}`,
      run: async (a) => {
        const c = await challenges.submit(a.id, a.result);
        return { status: c.status, score: c.score, feedback: c.feedback };
      },
    }),
  ];
}
