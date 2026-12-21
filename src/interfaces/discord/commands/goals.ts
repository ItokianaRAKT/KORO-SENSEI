import { SlashCommandBuilder } from 'discord.js';
import { shortId } from '../../../core/ids.js';
import { goalStatuses, horizons, type GoalStatus, type Horizon } from '../../../modules/goals/schema.js';
import type { SlashCommand } from './types.js';

const horizonLabels: Record<Horizon, string> = { short: 'Court terme', medium: 'Moyen terme', long: 'Long terme' };
const statusLabels: Record<GoalStatus, string> = { active: 'En cours', achieved: 'Atteint', abandoned: 'Abandonné' };

export const goalsCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('objectifs')
    .setDescription('Gérer les objectifs')
    .addSubcommand((s) =>
      s
        .setName('creer')
        .setDescription('Créer un objectif')
        .addStringOption((o) => o.setName('titre').setDescription('Titre').setRequired(true))
        .addStringOption((o) =>
          o.setName('horizon').setDescription('Horizon').setRequired(true).addChoices(...horizons.map((h) => ({ name: horizonLabels[h], value: h }))),
        )
        .addStringOption((o) => o.setName('echeance').setDescription('Échéance, ex. 2027-06-30'))
        .addStringOption((o) => o.setName('projet').setDescription('Projet lié (identifiant)')),
    )
    .addSubcommand((s) =>
      s
        .setName('liste')
        .setDescription('Lister les objectifs')
        .addStringOption((o) => o.setName('statut').setDescription('Statut').addChoices(...goalStatuses.map((g) => ({ name: statusLabels[g], value: g })))),
    )
    .addSubcommand((s) =>
      s
        .setName('statut')
        .setDescription('Changer le statut')
        .addStringOption((o) => o.setName('id').setDescription('Objectif').setRequired(true))
        .addStringOption((o) =>
          o.setName('statut').setDescription('Statut').setRequired(true).addChoices(...goalStatuses.map((g) => ({ name: statusLabels[g], value: g }))),
        ),
    ),
  async run(o, s) {
    const sub = o.getSubcommand(false);
    if (sub === 'creer') {
      const due = o.getString('echeance');
      const g = await s.goals.create({
        title: o.getString('titre') ?? '',
        horizon: o.getString('horizon') as Horizon,
        dueAt: due ? s.tz.parseDue(due, s.clock.now()) : undefined,
        projectId: o.getString('projet') ?? undefined,
      });
      return `🎯 Objectif \`${shortId(g.id)}\` créé : **${g.title}** (${horizonLabels[g.horizon].toLowerCase()})`;
    }
    if (sub === 'statut') {
      const g = await s.goals.update(o.getString('id') ?? '', { status: o.getString('statut') as GoalStatus });
      return `🎯 **${g.title}** : ${statusLabels[g.status].toLowerCase()}.`;
    }
    const status = o.getString('statut') as GoalStatus | null;
    const list = await s.goals.list(status ? [status] : undefined);
    if (list.length === 0) return 'Aucun objectif.';
    const lines = await Promise.all(
      list.map(async (g) => {
        const p = await s.tasks.goalProgress(g.id);
        const due = g.dueAt ? ` · ${s.tz.formatDate(new Date(g.dueAt))}` : '';
        return `\`${shortId(g.id)}\` 🎯 **${g.title}** · ${horizonLabels[g.horizon]}${due} · tâches ${p.done}/${p.total}`;
      }),
    );
    return lines.join('\n');
  },
};
