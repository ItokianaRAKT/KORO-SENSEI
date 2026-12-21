import { z } from 'zod';
import { defineTool } from '../../ai/tools.js';
import { shortId } from '../../core/ids.js';
import type { TimeZone } from '../../core/time.js';
import { repeatOptions, type ReminderService } from './service.js';

export function reminderTools(reminders: ReminderService, tz: TimeZone) {
  return [
    defineTool({
      name: 'reminder_create',
      description: 'Crée un rappel pour le propriétaire, ponctuel ou récurrent.',
      capability: 'reminder.create',
      defaultLevel: 'auto',
      schema: z.object({
        message: z.string().describe('Texte du rappel'),
        at: z.string().describe('Première échéance, ISO local, ex. 2026-12-24T18:00'),
        repeat: z.enum(repeatOptions).default('none').describe('none, daily, weekdays (lun-ven) ou weekly'),
      }),
      summary: (a) => `Créer le rappel « ${a.message} » (${a.at}, ${a.repeat})`,
      run: async (a) => {
        const r = await reminders.create({ message: a.message, at: tz.parse(a.at), repeat: a.repeat });
        return { id: shortId(r.id), at: tz.format(new Date(r.firstAt)), recurring: r.recurrence !== null };
      },
    }),
    defineTool({
      name: 'reminder_list',
      description: 'Liste les rappels actifs et en pause.',
      capability: 'reminder.read',
      defaultLevel: 'auto',
      schema: z.object({}),
      summary: () => 'Lister les rappels',
      run: async () =>
        (await reminders.list()).map((r) => ({
          id: shortId(r.id),
          message: r.message,
          status: r.status,
          next: r.nextAt ? tz.format(r.nextAt) : null,
          recurrence: r.recurrence,
        })),
    }),
    defineTool({
      name: 'reminder_delete',
      description: 'Supprime un rappel par son identifiant (préfixe accepté).',
      capability: 'reminder.delete',
      defaultLevel: 'confirm',
      schema: z.object({ id: z.string() }),
      summary: (a) => `Supprimer le rappel ${a.id}`,
      run: async (a) => ({ deleted: (await reminders.delete(a.id)).message }),
    }),
  ];
}
