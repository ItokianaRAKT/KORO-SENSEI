import { z } from 'zod';
import { defineTool } from '../../ai/tools.js';
import type { Clock } from '../../core/clock.js';
import { shortId } from '../../core/ids.js';
import type { TimeZone } from '../../core/time.js';
import { commitmentStatuses } from './schema.js';
import type { CommitmentService } from './service.js';

export function commitmentTools(commitments: CommitmentService, tz: TimeZone, clock: Clock) {
  return [
    defineTool({
      name: 'commitment_create',
      description:
        'Enregistre un engagement pris par le propriétaire (promesse, rendez-vous, livrable). Des rappels sont créés automatiquement 24 h et 1 h avant l’échéance.',
      capability: 'commitment.write',
      defaultLevel: 'auto',
      schema: z.object({
        description: z.string(),
        due: z.string().optional().describe('Échéance, ex. 2026-12-24T18:00'),
        counterpart: z.string().optional().describe('Envers qui'),
        context: z.string().optional(),
      }),
      summary: (a) => `Enregistrer l’engagement « ${a.description} »`,
      run: async (a) => {
        const c = await commitments.create({ ...a, dueAt: a.due ? tz.parseDue(a.due, clock.now()) : undefined });
        return { id: shortId(c.id), due: c.dueAt ? tz.format(new Date(c.dueAt)) : null };
      },
    }),
    defineTool({
      name: 'commitment_list',
      description: 'Liste les engagements (ouverts par défaut), en signalant ceux en retard.',
      capability: 'commitment.read',
      defaultLevel: 'auto',
      schema: z.object({ statuses: z.array(z.enum(commitmentStatuses)).optional() }),
      summary: () => 'Lister les engagements',
      run: async (a) =>
        (await commitments.list(a.statuses)).map((c) => ({
          id: shortId(c.id),
          description: c.description,
          counterpart: c.counterpart,
          due: c.dueAt ? tz.format(new Date(c.dueAt)) : null,
          status: c.status,
          late: c.late,
        })),
    }),
    defineTool({
      name: 'commitment_update',
      description: 'Marque un engagement tenu (done), annulé (cancelled) ou rouvert, ou change son échéance.',
      capability: 'commitment.write',
      defaultLevel: 'auto',
      schema: z.object({ id: z.string(), status: z.enum(commitmentStatuses).optional(), due: z.string().nullable().optional() }),
      summary: (a) => `Mettre à jour l’engagement ${a.id}`,
      run: async (a) => {
        if (a.due !== undefined) await commitments.reschedule(a.id, a.due ? tz.parseDue(a.due, clock.now()) : null);
        const c = a.status ? await commitments.setStatus(a.id, a.status) : await commitments.find(a.id);
        return { status: c.status, late: c.late };
      },
    }),
  ];
}
