import { SlashCommandBuilder, type SlashCommandSubcommandBuilder } from 'discord.js';
import { shortId } from '../../../core/ids.js';
import { describeFrequency } from '../../../modules/habits/service.js';
import { toFrequency } from '../../../modules/habits/tools.js';
import type { SlashCommand } from './types.js';

const idOption = (s: SlashCommandSubcommandBuilder) => s.addStringOption((o) => o.setName('id').setDescription('Habitude').setRequired(true));

export const habitsCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('habitudes')
    .setDescription('Suivre ses habitudes')
    .addSubcommand((s) =>
      s
        .setName('creer')
        .setDescription('Créer une habitude')
        .addStringOption((o) => o.setName('titre').setDescription('Titre').setRequired(true))
        .addStringOption((o) =>
          o
            .setName('frequence')
            .setDescription('Fréquence')
            .setRequired(true)
            .addChoices({ name: 'Chaque jour', value: 'daily' }, { name: 'Jours précis', value: 'weekdays' }, { name: 'N fois par semaine', value: 'weekly' }),
        )
        .addStringOption((o) => o.setName('jours').setDescription('Jours précis : 1,3,5 (1 = lundi)'))
        .addIntegerOption((o) => o.setName('fois').setDescription('Fois par semaine').setMinValue(1).setMaxValue(7)),
    )
    .addSubcommand((s) => s.setName('liste').setDescription('Habitudes du jour, séries et taux'))
    .addSubcommand((s) => idOption(s.setName('fait').setDescription('Noter comme fait aujourd’hui')))
    .addSubcommand((s) => idOption(s.setName('annuler').setDescription('Annuler la note d’aujourd’hui')))
    .addSubcommand((s) => idOption(s.setName('pause').setDescription('Désactiver une habitude')))
    .addSubcommand((s) => idOption(s.setName('reprendre').setDescription('Réactiver une habitude'))),
  async run(o, s) {
    const sub = o.getSubcommand(false);
    const id = o.getString('id') ?? '';
    if (sub === 'creer') {
      const days = (o.getString('jours') ?? '').match(/[1-7]/g)?.map(Number);
      const h = await s.habits.create({ title: o.getString('titre') ?? '', frequency: toFrequency(o.getString('frequence') ?? '', days, o.getInteger('fois') ?? undefined) });
      return `🌱 Habitude \`${shortId(h.id)}\` créée : **${h.title}** (${describeFrequency(h.frequency)})`;
    }
    if (sub === 'fait') {
      const h = await s.habits.log(id);
      return `✅ ${h.title} — série : ${(await s.habits.status(h.id)).streak} 🔥`;
    }
    if (sub === 'annuler') return `↩️ Note retirée : ${(await s.habits.unlog(id)).title}`;
    if (sub === 'pause') return `⏸️ Habitude désactivée : ${(await s.habits.setActive(id, false)).title}`;
    if (sub === 'reprendre') return `▶️ Habitude réactivée : ${(await s.habits.setActive(id, true)).title}`;
    const list = await s.habits.list();
    if (list.length === 0) return 'Aucune habitude active.';
    return list
      .map((h) => {
        const mark = h.doneToday ? '✅' : h.dueToday ? '⬜' : '➖';
        return `${mark} \`${shortId(h.id)}\` **${h.title}** · ${describeFrequency(h.frequency)} · série ${h.streak} 🔥 · 30 j : ${h.rate30}%`;
      })
      .join('\n');
  },
};
