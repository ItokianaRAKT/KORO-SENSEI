import { z } from 'zod';
import { defineTool } from '../../ai/tools.js';
import { shortId } from '../../core/ids.js';
import { levels } from './schema.js';
import type { LearningService } from './service.js';

export function learningTools(learning: LearningService) {
  return [
    defineTool({
      name: 'learning_path_create',
      description: 'Crée un parcours d’apprentissage structuré (modules et étapes) pour un sujet.',
      capability: 'learning.write',
      defaultLevel: 'auto',
      schema: z.object({ subject: z.string(), goal: z.string(), level: z.enum(levels) }),
      summary: (a) => `Créer un parcours « ${a.subject} »`,
      run: async (a) => {
        const p = await learning.createPath(a);
        return { id: shortId(p.id), steps: (await learning.steps(p.id)).map((s) => `${s.modulePosition}.${s.position} ${s.title}`) };
      },
    }),
    defineTool({
      name: 'learning_status',
      description: 'Parcours d’apprentissage, progression, étape en cours et révisions dues.',
      capability: 'learning.read',
      defaultLevel: 'auto',
      schema: z.object({}),
      summary: () => 'Lire les parcours',
      run: async () => ({
        paths: await Promise.all(
          (await learning.list()).map(async (p) => {
            const step = (await learning.current(p.id)).step;
            return { id: shortId(p.id), subject: p.subject, status: p.status, progress: `${p.done}/${p.total}`, current: step ? { title: step.title, content: step.content } : null };
          }),
        ),
        dueReviews: (await learning.dueReviews()).map((g) => ({ gapId: shortId(g.id), path: shortId(g.pathId), topic: g.topic })),
      }),
    }),
    defineTool({
      name: 'learning_step_done',
      description: 'Valide l’étape en cours d’un parcours.',
      capability: 'learning.write',
      defaultLevel: 'auto',
      schema: z.object({ pathId: z.string() }),
      summary: (a) => `Valider l’étape en cours du parcours ${a.pathId}`,
      run: async (a) => {
        const r = await learning.completeCurrent(a.pathId);
        return { done: r.step.title, pathDone: r.pathDone, next: (await learning.current(a.pathId)).step?.title ?? null };
      },
    }),
    defineTool({
      name: 'learning_quiz',
      description: 'Génère et enregistre une question d’évaluation (étape en cours, ou lacune à réviser avec gapId).',
      capability: 'learning.write',
      defaultLevel: 'auto',
      schema: z.object({ pathId: z.string(), gapId: z.string().optional() }),
      summary: (a) => `Poser une question sur le parcours ${a.pathId}`,
      run: async (a) => {
        const q = await learning.quiz(a.pathId, a.gapId);
        return { questionId: shortId(q.id), question: q.question };
      },
    }),
    defineTool({
      name: 'learning_answer',
      description: 'Fait évaluer la réponse du propriétaire à une question enregistrée (note, correction, lacunes).',
      capability: 'learning.write',
      defaultLevel: 'auto',
      schema: z.object({ questionId: z.string(), answer: z.string() }),
      summary: (a) => `Évaluer la réponse à ${a.questionId}`,
      run: async (a) => {
        const r = await learning.answer(a.questionId, a.answer);
        return { score: r.score, feedback: r.feedback, newGaps: r.newGaps };
      },
    }),
  ];
}
