import { z } from 'zod';
import { defineTool } from '../../ai/tools.js';
import type { Clock } from '../../core/clock.js';
import type { TimeZone } from '../../core/time.js';
import { wrapUntrusted } from '../../research/types.js';
import type { CalendarEvent } from './port.js';
import type { CalendarService, Scheduled } from './service.js';

/** Event as given to the AI: titles, places and descriptions come from outside and stay marked untrusted. */
export function eventView(e: CalendarEvent, tz: TimeZone) {
  return {
    id: e.id,
    start: e.allDay ? tz.formatDate(e.start) : tz.format(e.start),
    end: e.allDay ? undefined : tz.format(e.end),
    allDay: e.allDay,
    link: e.link,
    details: wrapUntrusted([e.title, e.location, e.description?.slice(0, 500)].filter(Boolean).join('\n')),
  };
}

const scheduled = (r: Scheduled, tz: TimeZone) => ({ event: eventView(r.event, tz), conflicts: r.conflicts.map((c) => eventView(c, tz)) });

export function calendarTools(calendar: CalendarService, tz: TimeZone, clock: Clock) {
  const when = (s: string) => tz.parseWhen(s, clock.now());
  return [
    defineTool({
      name: 'calendar_agenda',
      description: 'Événements de l’agenda Google du propriétaire (1 à 14 jours à partir d’une date locale, défaut : aujourd’hui).',
      capability: 'calendar.read',
      defaultLevel: 'auto',
      schema: z.object({ date: z.string().optional().describe('YYYY-MM-DD'), days: z.number().int().min(1).max(14).optional() }),
      summary: (a) => `Lire l’agenda (${a.date ?? 'aujourd’hui'}, ${a.days ?? 1} j)`,
      run: async (a) => (await calendar.agenda(a.date ?? tz.localDate(clock.now()), a.days ?? 1)).map((e) => eventView(e, tz)),
    }),
    defineTool({
      name: 'calendar_create',
      description: 'Crée un événement dans l’agenda Google. Signale les chevauchements.',
      capability: 'calendar.write',
      defaultLevel: 'confirm',
      schema: z.object({ title: z.string(), start: z.string().describe('ISO local, ex. 2026-12-24T18:00'), end: z.string(), location: z.string().optional(), description: z.string().optional() }),
      summary: (a) => `Créer l’événement « ${a.title} » (${a.start} → ${a.end})`,
      run: async (a) => scheduled(await calendar.create({ ...a, start: when(a.start), end: when(a.end) }), tz),
    }),
    defineTool({
      name: 'calendar_move',
      description: 'Déplace un événement (durée conservée si la fin est omise). Signale les chevauchements.',
      capability: 'calendar.write',
      defaultLevel: 'confirm',
      schema: z.object({ id: z.string(), start: z.string(), end: z.string().optional() }),
      summary: (a) => `Déplacer l’événement ${a.id} à ${a.start}`,
      run: async (a) => scheduled(await calendar.move(a.id, when(a.start), a.end ? when(a.end) : undefined), tz),
    }),
    defineTool({
      name: 'calendar_update',
      description: 'Modifie le titre, le lieu ou la description d’un événement.',
      capability: 'calendar.write',
      defaultLevel: 'confirm',
      schema: z.object({ id: z.string(), title: z.string().optional(), location: z.string().optional(), description: z.string().optional() }),
      summary: (a) => `Modifier l’événement ${a.id}`,
      run: async ({ id, ...patch }) => eventView(await calendar.update(id, patch), tz),
    }),
    defineTool({
      name: 'calendar_delete',
      description: 'Supprime un événement de l’agenda Google.',
      capability: 'calendar.delete',
      defaultLevel: 'confirm',
      schema: z.object({ id: z.string() }),
      summary: (a) => `Supprimer l’événement ${a.id}`,
      run: async (a) => ({ deleted: eventView(await calendar.delete(a.id), tz) }),
    }),
  ];
}
