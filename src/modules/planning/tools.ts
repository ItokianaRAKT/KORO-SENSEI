import { z } from 'zod';
import { defineTool } from '../../ai/tools.js';
import type { Clock } from '../../core/clock.js';
import { shortId } from '../../core/ids.js';
import type { TimeZone } from '../../core/time.js';
import type { PlanContent } from './schema.js';
import type { PlanningService } from './service.js';

export function describePlan(c: PlanContent, tz: TimeZone): string {
  const t = (iso: string) => tz.local(new Date(iso)).toFormat('HH:mm');
  const out: string[] = [];
  for (const d of c.days) {
    out.push(`**${tz.formatDate(tz.atLocal(d.date, 12))}** — ${d.freeMinutes} min libres`);
    out.push(...(d.blocks.length ? d.blocks.map((b) => `  ${t(b.start)}–${t(b.end)} ${b.title}`) : ['  (rien de planifié)']));
  }
  if (c.fixed.length) out.push('', '**Fixe**', ...c.fixed.map((f) => `• ${f}`));
  if (c.conflicts.length) out.push('', '**⚠️ Conflits**', ...c.conflicts.map((f) => `• ${f}`));
  if (c.unscheduled.length) out.push('', '**Non planifié**', ...c.unscheduled.map((u) => `• ${u.title} — ${u.reason}`));
  return out.join('\n');
}

export function planningTools(planning: PlanningService, tz: TimeZone, clock: Clock) {
  const day = (d?: string) => d ?? tz.localDate(clock.now());
  return [
    defineTool({
      name: 'plan_propose',
      description:
        'Propose un plan (journée ou semaine) en plaçant les tâches ouvertes dans les disponibilités. Renvoie blocs, conflits et tâches non planifiées. Ne modifie rien.',
      capability: 'plan.read',
      defaultLevel: 'auto',
      schema: z.object({ kind: z.enum(['daily', 'weekly']), date: z.string().optional().describe('YYYY-MM-DD, aujourd’hui par défaut') }),
      summary: (a) => `Proposer un plan ${a.kind}`,
      run: async (a) => {
        const p = await planning.propose(a.kind, day(a.date));
        return { id: shortId(p.id), plan: describePlan(p.content, tz) };
      },
    }),
    defineTool({
      name: 'plan_accept',
      description: 'Accepte un plan proposé : crée un rappel au début de chaque bloc.',
      capability: 'plan.apply',
      defaultLevel: 'confirm',
      schema: z.object({ id: z.string() }),
      summary: (a) => `Accepter le plan ${a.id} (rappels de début de bloc)`,
      run: async (a) => ({ reminders: (await planning.accept(a.id)).reminders }),
    }),
    defineTool({
      name: 'availability_list',
      description: 'Disponibilités hebdomadaires du propriétaire (1 = lundi).',
      capability: 'plan.read',
      defaultLevel: 'auto',
      schema: z.object({}),
      summary: () => 'Lire les disponibilités',
      run: async () => (await planning.weeklyAvailability()).map((a) => ({ weekday: a.weekday, start: a.start, end: a.end })),
    }),
    defineTool({
      name: 'availability_exception',
      description: 'Déclare une indisponibilité (journée entière ou créneau) ou un créneau libre supplémentaire pour une date.',
      capability: 'plan.write',
      defaultLevel: 'auto',
      schema: z.object({
        date: z.string().describe('YYYY-MM-DD'),
        kind: z.enum(['unavailable', 'available']),
        start: z.string().optional().describe('HH:mm'),
        end: z.string().optional().describe('HH:mm'),
        note: z.string().optional(),
      }),
      summary: (a) => `${a.kind === 'unavailable' ? 'Indisponible' : 'Disponible'} le ${a.date}`,
      run: async (a) => await planning.addException(a),
    }),
  ];
}
