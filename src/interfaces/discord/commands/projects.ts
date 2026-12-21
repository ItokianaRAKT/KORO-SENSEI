import { SlashCommandBuilder } from 'discord.js';
import { shortId } from '../../../core/ids.js';
import { priorities, projectStatuses, type Priority, type ProjectStatus } from '../../../modules/projects/schema.js';
import type { SlashCommand } from './types.js';

const statusLabels: Record<ProjectStatus, string> = { active: 'Actif', paused: 'En pause', archived: 'Archivé', done: 'Terminé' };
const prioLabels: Record<Priority, string> = { low: 'Basse', medium: 'Moyenne', high: 'Haute' };
const bar = (pct: number) => '▰'.repeat(Math.round(pct / 10)) + '▱'.repeat(10 - Math.round(pct / 10));

export const projectsCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('projets')
    .setDescription('Gérer les projets')
    .addSubcommand((s) =>
      s
        .setName('creer')
        .setDescription('Créer un projet')
        .addStringOption((o) => o.setName('titre').setDescription('Titre').setRequired(true))
        .addStringOption((o) => o.setName('description').setDescription('Description'))
        .addStringOption((o) => o.setName('priorite').setDescription('Priorité').addChoices(...priorities.map((p) => ({ name: prioLabels[p], value: p }))))
        .addStringOption((o) => o.setName('echeance').setDescription('Échéance, ex. 2027-03-31')),
    )
    .addSubcommand((s) =>
      s
        .setName('liste')
        .setDescription('Lister les projets')
        .addStringOption((o) => o.setName('statut').setDescription('Statut').addChoices(...projectStatuses.map((p) => ({ name: statusLabels[p], value: p })))),
    )
    .addSubcommand((s) => s.setName('voir').setDescription('Détails d’un projet').addStringOption((o) => o.setName('id').setDescription('Identifiant').setRequired(true)))
    .addSubcommand((s) =>
      s
        .setName('etape')
        .setDescription('Ajouter une étape')
        .addStringOption((o) => o.setName('id').setDescription('Projet').setRequired(true))
        .addStringOption((o) => o.setName('titre').setDescription('Étape').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('valider')
        .setDescription('Terminer une étape')
        .addStringOption((o) => o.setName('id').setDescription('Projet').setRequired(true))
        .addIntegerOption((o) => o.setName('numero').setDescription('Numéro de l’étape').setRequired(true).setMinValue(1)),
    )
    .addSubcommand((s) =>
      s
        .setName('note')
        .setDescription('Ajouter une note')
        .addStringOption((o) => o.setName('id').setDescription('Projet').setRequired(true))
        .addStringOption((o) => o.setName('texte').setDescription('Note').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('statut')
        .setDescription('Changer le statut')
        .addStringOption((o) => o.setName('id').setDescription('Projet').setRequired(true))
        .addStringOption((o) =>
          o.setName('statut').setDescription('Statut').setRequired(true).addChoices(...projectStatuses.map((p) => ({ name: statusLabels[p], value: p }))),
        ),
    ),
  async run(o, s) {
    const sub = o.getSubcommand(false);
    const id = o.getString('id') ?? '';
    const due = o.getString('echeance');
    if (sub === 'creer') {
      const p = await s.projects.create({
        title: o.getString('titre') ?? '',
        description: o.getString('description') ?? undefined,
        priority: (o.getString('priorite') ?? undefined) as Priority | undefined,
        dueAt: due ? s.tz.parseDue(due, s.clock.now()) : undefined,
      });
      return `📁 Projet \`${shortId(p.id)}\` créé : **${p.title}**`;
    }
    if (sub === 'etape') return `Étape ${(await s.projects.addStep(id, o.getString('titre') ?? '')).position} ajoutée.`;
    if (sub === 'valider') return `✅ Étape terminée : ${(await s.projects.completeStep(id, o.getInteger('numero') ?? 0)).title}`;
    if (sub === 'note') {
      await s.projects.addNote(id, o.getString('texte') ?? '');
      return 'Note ajoutée.';
    }
    if (sub === 'statut') {
      const p = await s.projects.update(id, { status: o.getString('statut') as ProjectStatus });
      return `**${p.title}** : ${statusLabels[p.status].toLowerCase()}.`;
    }
    if (sub === 'voir') {
      const d = await s.projects.details(id);
      return [
        `📁 **${d.title}** \`${shortId(d.id)}\` · ${statusLabels[d.status]} · priorité ${prioLabels[d.priority].toLowerCase()}${d.dueAt ? ` · échéance ${s.tz.formatDate(new Date(d.dueAt))}` : ''}`,
        d.description,
        `${bar(d.progress)} ${d.progress}%`,
        ...d.steps.map((st) => `${st.status === 'done' ? '✅' : '⬜'} ${st.position}. ${st.title}`),
        d.notes.length ? '\n**Notes récentes**\n' + d.notes.map((n) => `• ${n.content}`).join('\n') : '',
        d.events.length ? '\n**Historique**\n' + d.events.map((e) => `• ${s.tz.formatDate(new Date(e.at))} — ${e.detail}`).join('\n') : '',
      ]
        .filter(Boolean)
        .join('\n');
    }
    const status = o.getString('statut') as ProjectStatus | null;
    const list = await s.projects.list(status ? [status] : undefined);
    if (list.length === 0) return 'Aucun projet.';
    return list
      .map((p) => `\`${shortId(p.id)}\` ${bar(p.progress)} **${p.title}** · ${prioLabels[p.priority]}${p.status === 'paused' ? ' · ⏸️' : ''}${p.dueAt ? ` · ${s.tz.formatDate(new Date(p.dueAt))}` : ''}`)
      .join('\n');
  },
};
