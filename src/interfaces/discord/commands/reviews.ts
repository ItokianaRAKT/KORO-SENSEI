import { SlashCommandBuilder } from 'discord.js';
import type { ReviewPeriod } from '../../../modules/reviews/schema.js';
import type { SlashCommand } from './types.js';

const periodChoices = [
  { name: 'Semaine', value: 'week' },
  { name: 'Mois', value: 'month' },
];

export const reviewsCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('bilan')
    .setDescription('Bilans du jour, de la semaine, du mois et rétrospectives')
    .addSubcommand((s) => s.setName('jour').setDescription('Bilan d’aujourd’hui'))
    .addSubcommand((s) =>
      s
        .setName('periode')
        .setDescription('Bilan d’une semaine ou d’un mois')
        .addStringOption((o) => o.setName('periode').setDescription('Période').setRequired(true).addChoices(...periodChoices))
        .addStringOption((o) => o.setName('date').setDescription('Un jour de la période (YYYY-MM-DD, défaut : en cours)')),
    )
    .addSubcommand((s) =>
      s
        .setName('retro')
        .setDescription('Ta rétrospective de la période en cours')
        .addStringOption((o) => o.setName('periode').setDescription('Période').setRequired(true).addChoices(...periodChoices))
        .addStringOption((o) => o.setName('bien').setDescription('Ce qui a bien marché'))
        .addStringOption((o) => o.setName('ameliorer').setDescription('Ce qui est à améliorer'))
        .addStringOption((o) => o.setName('focus').setDescription('Le focus de la prochaine période')),
    )
    .addSubcommand((s) =>
      s
        .setName('historique')
        .setDescription('Rétrospectives passées')
        .addStringOption((o) => o.setName('periode').setDescription('Période').setRequired(true).addChoices(...periodChoices)),
    ),
  async run(o, s) {
    const sub = o.getSubcommand(false);
    const today = s.tz.localDate(s.clock.now());
    const period = (o.getString('periode') ?? 'week') as ReviewPeriod;
    if (sub === 'jour') return s.routines.compose('review', today);
    if (sub === 'periode') return (await s.reviews.generate(period, s.reviews.periodStart(period, o.getString('date') ?? today))).content;
    if (sub === 'retro') {
      await s.reviews.retro(period, s.reviews.periodStart(period, today), { wentWell: o.getString('bien') ?? '', toImprove: o.getString('ameliorer') ?? '', nextFocus: o.getString('focus') ?? '' });
      return '📝 Rétrospective enregistrée. Le focus sera rappelé au prochain bilan.';
    }
    const past = (await s.reviews.history(period)).filter((r) => r.retro);
    return past.length
      ? past.map((r) => `**${r.periodStart}** — ✅ ${r.retro?.wentWell || '—'} · 🔧 ${r.retro?.toImprove || '—'} · 🎯 ${r.retro?.nextFocus || '—'}`).join('\n')
      : 'Aucune rétrospective enregistrée.';
  },
};
