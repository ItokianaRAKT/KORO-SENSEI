import { SlashCommandBuilder } from 'discord.js';
import { shortId } from '../../../core/ids.js';
import { describePlan } from '../../../modules/planning/tools.js';
import type { SlashCommand } from './types.js';

const days = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const dayChoices = days.map((d, i) => ({ name: d, value: i + 1 }));

export const planningCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('planning')
    .setDescription('Disponibilités et plans proposés')
    .addSubcommand((s) =>
      s
        .setName('jour')
        .setDescription('Proposer le plan d’une journée')
        .addStringOption((o) => o.setName('date').setDescription('YYYY-MM-DD (aujourd’hui par défaut)')),
    )
    .addSubcommand((s) =>
      s
        .setName('semaine')
        .setDescription('Proposer le plan de la semaine')
        .addStringOption((o) => o.setName('date').setDescription('Un jour de la semaine visée')),
    )
    .addSubcommand((s) =>
      s
        .setName('accepter')
        .setDescription('Accepter un plan (rappels en début de bloc)')
        .addStringOption((o) => o.setName('id').setDescription('Plan').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('rejeter')
        .setDescription('Rejeter un plan')
        .addStringOption((o) => o.setName('id').setDescription('Plan').setRequired(true)),
    )
    .addSubcommand((s) => s.setName('dispos').setDescription('Voir les disponibilités hebdomadaires'))
    .addSubcommand((s) =>
      s
        .setName('dispo-ajouter')
        .setDescription('Ajouter un créneau hebdomadaire libre')
        .addIntegerOption((o) => o.setName('jour').setDescription('Jour').setRequired(true).addChoices(...dayChoices))
        .addStringOption((o) => o.setName('debut').setDescription('HH:mm').setRequired(true))
        .addStringOption((o) => o.setName('fin').setDescription('HH:mm').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('dispo-vider')
        .setDescription('Retirer les créneaux d’un jour')
        .addIntegerOption((o) => o.setName('jour').setDescription('Jour').setRequired(true).addChoices(...dayChoices)),
    )
    .addSubcommand((s) =>
      s
        .setName('indispo')
        .setDescription('Déclarer une indisponibilité ponctuelle')
        .addStringOption((o) => o.setName('date').setDescription('YYYY-MM-DD').setRequired(true))
        .addStringOption((o) => o.setName('debut').setDescription('HH:mm (vide = journée)'))
        .addStringOption((o) => o.setName('fin').setDescription('HH:mm')),
    ),
  async run(o, s) {
    const sub = o.getSubcommand(false);
    const date = o.getString('date') ?? s.tz.localDate(s.clock.now());
    if (sub === 'jour' || sub === 'semaine') {
      const p = await s.planning.propose(sub === 'jour' ? 'daily' : 'weekly', date);
      if ((await s.planning.weeklyAvailability()).length === 0)
        return 'Aucune disponibilité configurée : ajoute des créneaux avec `/planning dispo-ajouter`.';
      return `📅 Plan proposé \`${shortId(p.id)}\` — \`/planning accepter id:${shortId(p.id)}\` pour programmer les rappels.\n\n${describePlan(p.content, s.tz)}`;
    }
    if (sub === 'accepter') {
      const r = await s.planning.accept(o.getString('id') ?? '');
      return `✅ Plan accepté : ${r.reminders} rappel(s) programmé(s).`;
    }
    if (sub === 'rejeter') {
      await s.planning.reject(o.getString('id') ?? '');
      return 'Plan rejeté.';
    }
    if (sub === 'dispo-ajouter') {
      await s.planning.addAvailability(o.getInteger('jour') ?? 0, o.getString('debut') ?? '', o.getString('fin') ?? '');
      return 'Créneau ajouté.';
    }
    if (sub === 'dispo-vider') return `${await s.planning.clearAvailability(o.getInteger('jour') ?? 0)} créneau(x) retiré(s).`;
    if (sub === 'indispo') {
      await s.planning.addException({
        date: o.getString('date') ?? '',
        kind: 'unavailable',
        start: o.getString('debut') ?? undefined,
        end: o.getString('fin') ?? undefined,
      });
      return 'Indisponibilité enregistrée.';
    }
    const list = await s.planning.weeklyAvailability();
    return list.length ? list.map((a) => `${days[a.weekday - 1]} ${a.start}–${a.end}`).join('\n') : 'Aucune disponibilité configurée.';
  },
};
