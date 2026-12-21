import { SlashCommandBuilder, type SlashCommandSubcommandBuilder } from 'discord.js';
import { shortId } from '../../../core/ids.js';
import { levels, type Level } from '../../../modules/learning/schema.js';
import type { SlashCommand } from './types.js';

const levelLabels: Record<Level, string> = { beginner: 'Débutant', intermediate: 'Intermédiaire', advanced: 'Avancé' };
const idOption = (s: SlashCommandSubcommandBuilder) => s.addStringOption((o) => o.setName('id').setDescription('Parcours').setRequired(true));

export const learningCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('apprentissage')
    .setDescription('Parcours d’apprentissage, évaluations et révisions')
    .addSubcommand((s) =>
      s
        .setName('nouveau')
        .setDescription('Créer un parcours (généré par l’IA)')
        .addStringOption((o) => o.setName('sujet').setDescription('Sujet').setRequired(true))
        .addStringOption((o) => o.setName('objectif').setDescription('Objectif visé').setRequired(true))
        .addStringOption((o) =>
          o.setName('niveau').setDescription('Niveau actuel').setRequired(true).addChoices(...levels.map((l) => ({ name: levelLabels[l], value: l }))),
        ),
    )
    .addSubcommand((s) => s.setName('liste').setDescription('Parcours et progression'))
    .addSubcommand((s) => idOption(s.setName('voir').setDescription('Plan du parcours')))
    .addSubcommand((s) => idOption(s.setName('etape').setDescription('Étape en cours')))
    .addSubcommand((s) => idOption(s.setName('valider').setDescription('Valider l’étape en cours')))
    .addSubcommand((s) =>
      idOption(s.setName('quiz').setDescription('Question d’évaluation')).addStringOption((o) => o.setName('lacune').setDescription('Lacune à réviser')),
    )
    .addSubcommand((s) =>
      s
        .setName('repondre')
        .setDescription('Répondre à une question')
        .addStringOption((o) => o.setName('question').setDescription('Identifiant de la question').setRequired(true))
        .addStringOption((o) => o.setName('reponse').setDescription('Ta réponse').setRequired(true)),
    )
    .addSubcommand((s) => s.setName('revisions').setDescription('Révisions dues')),
  async run(o, s) {
    const sub = o.getSubcommand(false);
    const id = o.getString('id') ?? '';
    if (sub === 'nouveau') {
      const p = await s.learning.createPath({ subject: o.getString('sujet') ?? '', goal: o.getString('objectif') ?? '', level: o.getString('niveau') as Level });
      return `📚 Parcours \`${shortId(p.id)}\` créé : **${p.subject}** (${(await s.learning.steps(p.id)).length} étapes). \`/apprentissage etape id:${shortId(p.id)}\` pour commencer.`;
    }
    if (sub === 'voir') {
      const p = await s.learning.find(id);
      let module = 0;
      return [`📚 **${p.subject}** — ${p.goal}`]
        .concat(
          (await s.learning.steps(p.id)).flatMap((st) => {
            const head = st.modulePosition !== module ? [`\n**${st.modulePosition}. ${st.moduleTitle}**`] : [];
            module = st.modulePosition;
            return [...head, `${st.status === 'done' ? '✅' : '⬜'} ${st.modulePosition}.${st.position} ${st.title}`];
          }),
        )
        .join('\n');
    }
    if (sub === 'etape') {
      const { path, step } = await s.learning.current(id);
      return step ? `**${path.subject} — ${step.moduleTitle}**\n**${step.modulePosition}.${step.position} ${step.title}**\n\n${step.content}` : '🎓 Parcours terminé.';
    }
    if (sub === 'valider') {
      const r = await s.learning.completeCurrent(id);
      const next = (await s.learning.current(id)).step;
      return r.pathDone ? `🎓 Parcours terminé ! Dernière étape : ${r.step.title}` : `✅ ${r.step.title}. Suivante : ${next?.title}`;
    }
    if (sub === 'quiz') {
      const q = await s.learning.quiz(id, o.getString('lacune') ?? undefined);
      return `❓ Question \`${shortId(q.id)}\` :\n${q.question}\n\nRéponds avec \`/apprentissage repondre question:${shortId(q.id)}\`.`;
    }
    if (sub === 'repondre') {
      const r = await s.learning.answer(o.getString('question') ?? '', o.getString('reponse') ?? '');
      const gaps = r.newGaps.length ? `\nÀ revoir : ${r.newGaps.join(', ')} (révision demain).` : '';
      return `Note : **${r.score}/100**\n${r.feedback}${gaps}`;
    }
    if (sub === 'revisions') {
      const due = await s.learning.dueReviews();
      return due.length
        ? due.map((g) => `🔁 \`${shortId(g.id)}\` ${g.subject} — ${g.topic} · \`/apprentissage quiz id:${shortId(g.pathId)} lacune:${shortId(g.id)}\``).join('\n')
        : 'Aucune révision due.';
    }
    const list = await s.learning.list();
    return list.length
      ? list.map((p) => `📚 \`${shortId(p.id)}\` **${p.subject}** · ${p.done}/${p.total} étapes${p.status === 'done' ? ' · 🎓' : p.status === 'paused' ? ' · ⏸️' : ''}`).join('\n')
      : 'Aucun parcours. `/apprentissage nouveau` pour commencer.';
  },
};
