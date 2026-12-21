import { z } from 'zod';
import { defineTool } from '../../ai/tools.js';
import { UserError } from '../../core/errors.js';
import { shortId } from '../../core/ids.js';
import type { Frequency } from './schema.js';
import { describeFrequency, type HabitService } from './service.js';

/** Flat input (easier for models and slash commands) → validated frequency. */
export function toFrequency(type: string, days?: number[], times?: number): Frequency {
  if (type === 'daily') return { type: 'daily' };
  if (type === 'weekdays') {
    if (!days?.length) throw new UserError('Précise les jours (1 = lundi … 7 = dimanche).');
    return { type: 'weekdays', days };
  }
  if (type === 'weekly') return { type: 'weekly', times: times ?? 1 };
  throw new UserError(`Fréquence inconnue : ${type}`);
}

export function habitTools(habits: HabitService) {
  return [
    defineTool({
      name: 'habit_create',
      description: 'Crée une habitude : daily, weekdays (jours précis, 1=lundi…7=dimanche) ou weekly (N fois par semaine).',
      capability: 'habit.write',
      defaultLevel: 'auto',
      schema: z.object({
        title: z.string(),
        frequency: z.enum(['daily', 'weekdays', 'weekly']),
        days: z.array(z.number().int().min(1).max(7)).optional(),
        times: z.number().int().min(1).max(7).optional(),
      }),
      summary: (a) => `Créer l’habitude « ${a.title} »`,
      run: async (a) => ({ id: shortId((await habits.create({ title: a.title, frequency: toFrequency(a.frequency, a.days, a.times) })).id) }),
    }),
    defineTool({
      name: 'habit_list',
      description: 'Liste les habitudes actives avec série, statut du jour et taux sur 30 jours.',
      capability: 'habit.read',
      defaultLevel: 'auto',
      schema: z.object({}),
      summary: () => 'Lister les habitudes',
      run: async () =>
        (await habits.list()).map((h) => ({
          id: shortId(h.id),
          title: h.title,
          frequency: describeFrequency(h.frequency),
          doneToday: h.doneToday,
          dueToday: h.dueToday,
          streak: h.streak,
          rate30: `${h.rate30}%`,
        })),
    }),
    defineTool({
      name: 'habit_log',
      description: 'Note qu’une habitude a été faite (aujourd’hui par défaut, ou date YYYY-MM-DD).',
      capability: 'habit.write',
      defaultLevel: 'auto',
      schema: z.object({ id: z.string(), date: z.string().optional(), note: z.string().optional() }),
      summary: (a) => `Noter l’habitude ${a.id}`,
      run: async (a) => {
        const h = await habits.log(a.id, a.date, a.note);
        return { title: h.title, streak: (await habits.status(h.id)).streak };
      },
    }),
  ];
}
