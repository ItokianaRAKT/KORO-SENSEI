import { SlashCommandBuilder } from 'discord.js';
import type { TimeZone } from '../../../core/time.js';
import type { CalendarEvent } from '../../../modules/calendar/port.js';
import type { Scheduled } from '../../../modules/calendar/service.js';
import type { SlashCommand } from './types.js';

const line = (e: CalendarEvent, tz: TimeZone) =>
  `\`${e.id.slice(0, 8)}\` ${e.allDay ? 'journée' : `${tz.local(e.start).toFormat('HH:mm')}–${tz.local(e.end).toFormat('HH:mm')}`} ${e.title}${e.location ? ` · ${e.location}` : ''}`;

const withConflicts = (head: string, r: Scheduled, tz: TimeZone) =>
  [head, ...(r.conflicts.length ? ['⚠️ Chevauche :', ...r.conflicts.map((c) => `• ${tz.format(c.start)} ${c.title}`)] : [])].join('\n');

export const calendarCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('agenda')
    .setDescription('Agenda Google')
    .addSubcommand((s) =>
      s
        .setName('voir')
        .setDescription('Événements d’un jour ou de plusieurs')
        .addStringOption((o) => o.setName('date').setDescription('YYYY-MM-DD (défaut : aujourd’hui)'))
        .addIntegerOption((o) => o.setName('jours').setDescription('Nombre de jours (1-14)').setMinValue(1).setMaxValue(14)),
    )
    .addSubcommand((s) =>
      s
        .setName('ajouter')
        .setDescription('Créer un événement')
        .addStringOption((o) => o.setName('titre').setDescription('Titre').setRequired(true))
        .addStringOption((o) => o.setName('debut').setDescription('2026-12-24T18:00, 14:30 ou +2h').setRequired(true))
        .addStringOption((o) => o.setName('fin').setDescription('Fin').setRequired(true))
        .addStringOption((o) => o.setName('lieu').setDescription('Lieu')),
    )
    .addSubcommand((s) =>
      s
        .setName('deplacer')
        .setDescription('Déplacer un événement (durée conservée sans fin)')
        .addStringOption((o) => o.setName('id').setDescription('Événement').setRequired(true))
        .addStringOption((o) => o.setName('debut').setDescription('Nouveau début').setRequired(true))
        .addStringOption((o) => o.setName('fin').setDescription('Nouvelle fin')),
    )
    .addSubcommand((s) =>
      s
        .setName('supprimer')
        .setDescription('Supprimer un événement')
        .addStringOption((o) => o.setName('id').setDescription('Événement').setRequired(true)),
    ),
  async run(o, s) {
    const sub = o.getSubcommand(false);
    const when = (v: string) => s.tz.parseWhen(v, s.clock.now());
    if (sub === 'ajouter') {
      const r = await s.calendar.create({ title: o.getString('titre') ?? '', start: when(o.getString('debut') ?? ''), end: when(o.getString('fin') ?? ''), location: o.getString('lieu') ?? undefined });
      return withConflicts(`📅 Ajouté : ${s.tz.format(r.event.start)} ${r.event.title} (\`${r.event.id.slice(0, 8)}\`)`, r, s.tz);
    }
    if (sub === 'deplacer') {
      const fin = o.getString('fin');
      const r = await s.calendar.move(o.getString('id') ?? '', when(o.getString('debut') ?? ''), fin ? when(fin) : undefined);
      return withConflicts(`📅 Déplacé : ${r.event.title} → ${s.tz.format(r.event.start)}`, r, s.tz);
    }
    if (sub === 'supprimer') return `🗑️ Supprimé : ${(await s.calendar.delete(o.getString('id') ?? '')).title}`;
    const date = o.getString('date') ?? s.tz.localDate(s.clock.now());
    const events = await s.calendar.agenda(date, o.getInteger('jours') ?? 1);
    if (!events.length) return 'Aucun événement.';
    const byDay = new Map<string, string[]>();
    for (const e of events) byDay.set(s.tz.formatDate(e.start), [...(byDay.get(s.tz.formatDate(e.start)) ?? []), line(e, s.tz)]);
    return [...byDay].map(([d, l]) => `**${d}**\n${l.join('\n')}`).join('\n');
  },
};
