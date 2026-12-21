import { z } from 'zod';
import { defineTool } from '../../ai/tools.js';
import type { Clock } from '../../core/clock.js';
import { shortId } from '../../core/ids.js';
import type { TimeZone } from '../../core/time.js';
import type { TaskService } from '../tasks/service.js';
import { goalStatuses, horizons } from './schema.js';
import type { GoalService } from './service.js';

export function goalTools(goals: GoalService, tasks: TaskService, tz: TimeZone, clock: Clock) {
  const due = (s?: string | null) => (s === undefined ? undefined : s ? tz.parseDue(s, clock.now()) : null);
  return [
    defineTool({
      name: 'goal_create',
      description: 'Crée un objectif (horizon court, moyen ou long terme).',
      capability: 'goal.write',
      defaultLevel: 'auto',
      schema: z.object({
        title: z.string(),
        horizon: z.enum(horizons),
        description: z.string().optional(),
        due: z.string().optional(),
        projectId: z.string().optional(),
      }),
      summary: (a) => `Créer l’objectif « ${a.title} »`,
      run: async (a) => ({ id: shortId((await goals.create({ ...a, dueAt: due(a.due) ?? undefined })).id) }),
    }),
    defineTool({
      name: 'goal_list',
      description: 'Liste les objectifs avec leur progression (tâches liées terminées).',
      capability: 'goal.read',
      defaultLevel: 'auto',
      schema: z.object({ statuses: z.array(z.enum(goalStatuses)).optional() }),
      summary: () => 'Lister les objectifs',
      run: async (a) =>
        Promise.all(
          (await goals.list(a.statuses)).map(async (g) => {
          const p = await tasks.goalProgress(g.id);
          return {
            id: shortId(g.id),
            title: g.title,
            horizon: g.horizon,
            status: g.status,
            due: g.dueAt ? tz.formatDate(new Date(g.dueAt)) : null,
            tasks: `${p.done}/${p.total}`,
          };
        }),
        ),
    }),
    defineTool({
      name: 'goal_update',
      description: 'Modifie un objectif (statut achieved/abandoned, échéance, titre…).',
      capability: 'goal.write',
      defaultLevel: 'auto',
      schema: z.object({
        id: z.string(),
        title: z.string().optional(),
        description: z.string().optional(),
        status: z.enum(goalStatuses).optional(),
        horizon: z.enum(horizons).optional(),
        due: z.string().nullable().optional(),
      }),
      summary: (a) => `Modifier l’objectif ${a.id}`,
      run: async (a) => ({ status: (await goals.update(a.id, { ...a, dueAt: due(a.due) })).status }),
    }),
  ];
}
