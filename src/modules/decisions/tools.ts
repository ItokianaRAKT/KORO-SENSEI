import { z } from 'zod';
import { defineTool } from '../../ai/tools.js';
import type { Clock } from '../../core/clock.js';
import { shortId } from '../../core/ids.js';
import type { TimeZone } from '../../core/time.js';
import type { DecisionService } from './service.js';

export function decisionTools(decisions: DecisionService, tz: TimeZone, clock: Clock) {
  return [
    defineTool({
      name: 'decision_analyze',
      description: 'Analyse une décision entre plusieurs options (avantages, inconvénients, risques, recommandation), avec le contexte personnel et éventuellement une recherche web.',
      capability: 'decision.write',
      defaultLevel: 'auto',
      schema: z.object({ question: z.string(), options: z.array(z.string()).min(2), withResearch: z.boolean().optional() }),
      summary: (a) => `Analyser la décision « ${a.question} »`,
      run: async (a) => {
        const d = await decisions.analyze(a);
        return { id: shortId(d.id), analysis: d.analysis };
      },
    }),
    defineTool({
      name: 'decision_record',
      description: 'Enregistre le choix final du propriétaire et, si demandé, une date de bilan.',
      capability: 'decision.write',
      defaultLevel: 'auto',
      schema: z.object({ id: z.string(), choice: z.string(), reasons: z.string().optional(), reviewAt: z.string().optional() }),
      summary: (a) => `Enregistrer le choix « ${a.choice} »`,
      run: async (a) => {
        const d = await decisions.decide(a.id, { ...a, reviewAt: a.reviewAt ? tz.parseDue(a.reviewAt, clock.now()) : undefined });
        return { status: d.status, reviewAt: d.reviewAt };
      },
    }),
    defineTool({
      name: 'decision_list',
      description: 'Décisions ouvertes et prises (en attente de bilan).',
      capability: 'decision.read',
      defaultLevel: 'auto',
      schema: z.object({}),
      summary: () => 'Lister les décisions',
      run: async () => (await decisions.list()).map((d) => ({ id: shortId(d.id), question: d.question, status: d.status, choice: d.choice, reviewAt: d.reviewAt })),
    }),
  ];
}
