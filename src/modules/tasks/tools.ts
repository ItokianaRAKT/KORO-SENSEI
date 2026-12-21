import { z } from 'zod';
import { defineTool } from '../../ai/tools.js';
import type { Clock } from '../../core/clock.js';
import { shortId } from '../../core/ids.js';
import type { TimeZone } from '../../core/time.js';
import { priorities } from '../projects/schema.js';
import { taskStatuses } from './schema.js';
import type { Task, TaskService } from './service.js';

export function taskTools(tasks: TaskService, tz: TimeZone, clock: Clock) {
  const due = (s?: string | null) => (s === undefined ? undefined : s ? tz.parseDue(s, clock.now()) : null);
  const view = (t: Task) => ({
    id: shortId(t.id),
    title: t.title,
    status: t.status,
    priority: t.priority,
    due: t.dueAt ? tz.format(new Date(t.dueAt)) : null,
    estimateMin: t.estimateMin,
    parent: t.parentId ? shortId(t.parentId) : null,
    project: t.projectId ? shortId(t.projectId) : null,
    goal: t.goalId ? shortId(t.goalId) : null,
  });
  return [
    defineTool({
      name: 'task_create',
      description: 'Crée une tâche ou une sous-tâche (parentId), éventuellement liée à un projet ou un objectif.',
      capability: 'task.write',
      defaultLevel: 'auto',
      schema: z.object({
        title: z.string(),
        notes: z.string().optional(),
        parentId: z.string().optional(),
        projectId: z.string().optional(),
        goalId: z.string().optional(),
        priority: z.enum(priorities).optional(),
        due: z.string().optional().describe('Échéance, ex. 2026-12-24 ou 2026-12-24T18:00'),
        estimateMin: z.number().int().positive().optional(),
      }),
      summary: (a) => `Créer la tâche « ${a.title} »`,
      run: async (a) => view(await tasks.create({ ...a, dueAt: due(a.due) ?? undefined })),
    }),
    defineTool({
      name: 'task_list',
      description: 'Liste les tâches (ouvertes par défaut). dueBefore filtre les échéances.',
      capability: 'task.read',
      defaultLevel: 'auto',
      schema: z.object({
        statuses: z.array(z.enum(taskStatuses)).optional(),
        projectId: z.string().optional(),
        goalId: z.string().optional(),
        dueBefore: z.string().optional(),
      }),
      summary: () => 'Lister les tâches',
      run: async (a) => (await tasks.list({ ...a, dueBefore: due(a.dueBefore) ?? undefined })).map(view),
    }),
    defineTool({
      name: 'task_update',
      description: 'Change le statut (todo, doing, done, cancelled) ou les champs d’une tâche.',
      capability: 'task.write',
      defaultLevel: 'auto',
      schema: z.object({
        id: z.string(),
        status: z.enum(taskStatuses).optional(),
        title: z.string().optional(),
        notes: z.string().optional(),
        priority: z.enum(priorities).optional(),
        due: z.string().nullable().optional(),
        estimateMin: z.number().int().positive().nullable().optional(),
      }),
      summary: (a) => `Modifier la tâche ${a.id}${a.status ? ` (${a.status})` : ''}`,
      run: async (a) => {
        if (a.title || a.notes !== undefined || a.priority || a.due !== undefined || a.estimateMin !== undefined)
          await tasks.update(a.id, { ...a, dueAt: due(a.due) });
        return view(a.status ? await tasks.setStatus(a.id, a.status) : await tasks.find(a.id));
      },
    }),
  ];
}
