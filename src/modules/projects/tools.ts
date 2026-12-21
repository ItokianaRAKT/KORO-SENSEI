import { z } from 'zod';
import { defineTool } from '../../ai/tools.js';
import { shortId } from '../../core/ids.js';
import type { TimeZone } from '../../core/time.js';
import type { Clock } from '../../core/clock.js';
import { priorities, projectStatuses } from './schema.js';
import type { ProjectService } from './service.js';

export function projectTools(projects: ProjectService, tz: TimeZone, clock: Clock) {
  const due = (s?: string | null) => (s === undefined ? undefined : s === null || s === '' ? null : tz.parseDue(s, clock.now()));
  const fmt = (iso: string | null) => (iso ? tz.formatDate(new Date(iso)) : null);
  return [
    defineTool({
      name: 'project_create',
      description: 'Crée un projet.',
      capability: 'project.write',
      defaultLevel: 'auto',
      schema: z.object({
        title: z.string(),
        description: z.string().optional(),
        priority: z.enum(priorities).optional(),
        due: z.string().optional().describe('Échéance, ex. 2027-03-31'),
        steps: z.array(z.string()).optional().describe('Étapes initiales'),
      }),
      summary: (a) => `Créer le projet « ${a.title} »`,
      run: async (a) => {
        const p = await projects.create({ ...a, dueAt: due(a.due) ?? undefined });
        for (const s of a.steps ?? []) await projects.addStep(p.id, s);
        return { id: shortId(p.id), title: p.title };
      },
    }),
    defineTool({
      name: 'project_list',
      description: 'Liste les projets (actifs et en pause par défaut).',
      capability: 'project.read',
      defaultLevel: 'auto',
      schema: z.object({ statuses: z.array(z.enum(projectStatuses)).optional() }),
      summary: () => 'Lister les projets',
      run: async (a) =>
        (await projects.list(a.statuses)).map((p) => ({
          id: shortId(p.id),
          title: p.title,
          status: p.status,
          priority: p.priority,
          due: fmt(p.dueAt),
          progress: `${p.progress}%`,
        })),
    }),
    defineTool({
      name: 'project_get',
      description: 'Détails d’un projet : étapes, notes récentes, historique.',
      capability: 'project.read',
      defaultLevel: 'auto',
      schema: z.object({ id: z.string() }),
      summary: (a) => `Lire le projet ${a.id}`,
      run: async (a) => {
        const d = await projects.details(a.id);
        return {
          id: shortId(d.id),
          title: d.title,
          description: d.description,
          status: d.status,
          priority: d.priority,
          due: fmt(d.dueAt),
          progress: `${d.progress}%`,
          steps: d.steps.map((s) => `${s.position}. [${s.status === 'done' ? 'x' : ' '}] ${s.title}`),
          notes: d.notes.map((n) => n.content),
          history: d.events.map((e) => `${fmt(e.at)} ${e.type}: ${e.detail}`),
        };
      },
    }),
    defineTool({
      name: 'project_update',
      description: 'Modifie un projet (titre, description, priorité, échéance, statut).',
      capability: 'project.write',
      defaultLevel: 'auto',
      schema: z.object({
        id: z.string(),
        title: z.string().optional(),
        description: z.string().optional(),
        priority: z.enum(priorities).optional(),
        due: z.string().nullable().optional().describe('Nouvelle échéance, ou null pour la retirer'),
        status: z.enum(projectStatuses).optional(),
      }),
      summary: (a) => `Modifier le projet ${a.id}`,
      run: async (a) => {
        const p = await projects.update(a.id, { ...a, dueAt: due(a.due) });
        return { id: shortId(p.id), status: p.status };
      },
    }),
    defineTool({
      name: 'project_add_step',
      description: 'Ajoute une étape à un projet.',
      capability: 'project.write',
      defaultLevel: 'auto',
      schema: z.object({ id: z.string(), title: z.string() }),
      summary: (a) => `Ajouter l’étape « ${a.title} » au projet ${a.id}`,
      run: async (a) => ({ position: (await projects.addStep(a.id, a.title)).position }),
    }),
    defineTool({
      name: 'project_complete_step',
      description: 'Marque une étape (numéro) comme terminée.',
      capability: 'project.write',
      defaultLevel: 'auto',
      schema: z.object({ id: z.string(), position: z.number().int().min(1) }),
      summary: (a) => `Terminer l’étape ${a.position} du projet ${a.id}`,
      run: async (a) => ({ done: (await projects.completeStep(a.id, a.position)).title }),
    }),
    defineTool({
      name: 'project_add_note',
      description: 'Ajoute une note à un projet.',
      capability: 'project.write',
      defaultLevel: 'auto',
      schema: z.object({ id: z.string(), content: z.string() }),
      summary: (a) => `Ajouter une note au projet ${a.id}`,
      run: async (a) => await projects.addNote(a.id, a.content),
    }),
  ];
}
