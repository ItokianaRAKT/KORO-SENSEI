import { SlashCommandBuilder } from 'discord.js';
import { formatSources } from '../../../modules/research/service.js';
import type { SlashCommand } from './types.js';

export const researchCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('recherche')
    .setDescription('Recherche web avec synthèse sourcée')
    .addSubcommand((s) =>
      s
        .setName('question')
        .setDescription('Lancer une recherche')
        .addStringOption((o) => o.setName('requete').setDescription('Ce que tu veux savoir').setRequired(true)),
    )
    .addSubcommand((s) => s.setName('historique').setDescription('Recherches récentes')),
  async run(o, s) {
    if (o.getSubcommand(false) === 'historique') {
      const runs = await s.research.history();
      return runs.length ? runs.map((r) => `• ${s.tz.format(new Date(r.createdAt))} — ${r.query} (${r.results.length} sources)`).join('\n') : 'Aucune recherche.';
    }
    const run = await s.research.research(o.getString('requete') ?? '');
    return `🔎 **${run.query}**\n\n${run.summary}\n\n**Sources**\n${formatSources(run.results)}\n_Contenu issu du web : à vérifier._`;
  },
};
