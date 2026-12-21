import { SlashCommandBuilder } from 'discord.js';
import { shortId } from '../../../core/ids.js';
import type { SlashCommand } from './types.js';

export const decisionsCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('decisions')
    .setDescription('Aide à la décision et suivi des résultats')
    .addSubcommand((s) =>
      s
        .setName('analyser')
        .setDescription('Analyser des options')
        .addStringOption((o) => o.setName('question').setDescription('La décision à prendre').setRequired(true))
        .addStringOption((o) => o.setName('options').setDescription('Options séparées par |').setRequired(true))
        .addBooleanOption((o) => o.setName('recherche').setDescription('Ajouter une recherche web')),
    )
    .addSubcommand((s) =>
      s
        .setName('choisir')
        .setDescription('Enregistrer ton choix')
        .addStringOption((o) => o.setName('id').setDescription('Décision').setRequired(true))
        .addStringOption((o) => o.setName('choix').setDescription('Option retenue').setRequired(true))
        .addStringOption((o) => o.setName('raisons').setDescription('Pourquoi'))
        .addStringOption((o) => o.setName('bilan').setDescription('Date du bilan, ex. 2027-03-01')),
    )
    .addSubcommand((s) =>
      s
        .setName('bilan')
        .setDescription('Noter le résultat')
        .addStringOption((o) => o.setName('id').setDescription('Décision').setRequired(true))
        .addStringOption((o) => o.setName('resultat').setDescription('Ce qui s’est passé').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('voir')
        .setDescription('Afficher une décision')
        .addStringOption((o) => o.setName('id').setDescription('Décision').setRequired(true)),
    )
    .addSubcommand((s) => s.setName('liste').setDescription('Décisions en cours')),
  async run(o, s) {
    const sub = o.getSubcommand(false);
    const id = o.getString('id') ?? '';
    if (sub === 'analyser') {
      const d = await s.decisions.analyze({
        question: o.getString('question') ?? '',
        options: (o.getString('options') ?? '').split('|'),
        withResearch: o.getBoolean('recherche') ?? false,
      });
      return `${s.decisions.describe(d)}\n\nID \`${shortId(d.id)}\` — \`/decisions choisir\` quand tu as tranché.`;
    }
    if (sub === 'choisir') {
      const review = o.getString('bilan');
      const d = await s.decisions.decide(id, {
        choice: o.getString('choix') ?? '',
        reasons: o.getString('raisons') ?? undefined,
        reviewAt: review ? s.tz.parseDue(review, s.clock.now()) : undefined,
      });
      return `✅ Choix enregistré : ${d.choice}${d.reviewAt ? ` · rappel de bilan le ${s.tz.formatDate(new Date(d.reviewAt))}` : ''}`;
    }
    if (sub === 'bilan') return `📝 Bilan enregistré pour « ${(await s.decisions.review(id, o.getString('resultat') ?? '')).question} ».`;
    if (sub === 'voir') return s.decisions.describe(await s.decisions.find(id));
    const list = await s.decisions.list();
    return list.length
      ? list.map((d) => `${d.status === 'open' ? '⚖️' : '✅'} \`${shortId(d.id)}\` ${d.question}${d.choice ? ` → ${d.choice}` : ''}`).join('\n')
      : 'Aucune décision en cours.';
  },
};
