import { SlashCommandBuilder, type SlashCommandSubcommandBuilder } from 'discord.js';
import { shortId } from '../../../core/ids.js';
import type { Challenge } from '../../../modules/challenges/service.js';
import type { SlashCommand } from './types.js';

const idOption = (s: SlashCommandSubcommandBuilder) => s.addStringOption((o) => o.setName('id').setDescription('Défi').setRequired(true));
const card = (c: Challenge) =>
  `🏆 \`${shortId(c.id)}\` **${c.title}** · ${c.category} · ${'◆'.repeat(c.difficulty)}${'◇'.repeat(5 - c.difficulty)}${c.estimateMin ? ` · ~${c.estimateMin} min` : ''}`;

export const challengesCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('defis')
    .setDescription('Défis personnels')
    .addSubcommand((s) =>
      s
        .setName('nouveau')
        .setDescription('Générer un défi')
        .addStringOption((o) => o.setName('categorie').setDescription('Ex. code, lecture, sport').setRequired(true))
        .addIntegerOption((o) => o.setName('difficulte').setDescription('1 à 5').setMinValue(1).setMaxValue(5))
        .addStringOption((o) => o.setName('parcours').setDescription('Parcours d’apprentissage lié')),
    )
    .addSubcommand((s) => s.setName('liste').setDescription('Défis en cours'))
    .addSubcommand((s) => idOption(s.setName('accepter').setDescription('Accepter un défi')))
    .addSubcommand((s) => idOption(s.setName('passer').setDescription('Passer un défi')))
    .addSubcommand((s) =>
      idOption(s.setName('soumettre').setDescription('Soumettre ta réalisation')).addStringOption((o) =>
        o.setName('resultat').setDescription('Ce que tu as fait').setRequired(true),
      ),
    )
    .addSubcommand((s) => s.setName('stats').setDescription('Statistiques')),
  async run(o, s) {
    const sub = o.getSubcommand(false);
    const id = o.getString('id') ?? '';
    if (sub === 'nouveau') {
      const c = await s.challenges.generate({
        category: o.getString('categorie') ?? '',
        difficulty: o.getInteger('difficulte') ?? undefined,
        pathId: o.getString('parcours') ?? undefined,
      });
      return `${card(c)}\n${c.description}\n\n\`/defis accepter id:${shortId(c.id)}\` pour relever le défi.`;
    }
    if (sub === 'accepter') return `💪 Défi accepté : ${(await s.challenges.accept(id)).title}`;
    if (sub === 'passer') return `⏭️ Défi passé : ${(await s.challenges.skip(id)).title}`;
    if (sub === 'soumettre') {
      const c = await s.challenges.submit(id, o.getString('resultat') ?? '');
      return `${c.status === 'done' ? '✅ Réussi' : '❌ Pas encore'} — **${c.score}/100**\n${c.feedback}`;
    }
    if (sub === 'stats') {
      const st = await s.challenges.stats();
      if (st.total === 0) return 'Aucun défi terminé pour l’instant.';
      return [
        `**${st.done}/${st.total}** réussis (${st.successRate} %) · score moyen ${st.averageScore}/100 · série ${st.streak} 🔥`,
        ...st.categories.map((c) => `• ${c.category} : ${c.done} ✅ / ${c.failed} ❌ · moy. ${c.averageScore}`),
      ].join('\n');
    }
    const list = await s.challenges.list();
    return list.length ? list.map((c) => `${card(c)}${c.status === 'accepted' ? ' · 💪 en cours' : ''}`).join('\n') : 'Aucun défi en cours.';
  },
};
