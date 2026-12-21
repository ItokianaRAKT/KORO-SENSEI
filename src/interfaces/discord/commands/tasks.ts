import { SlashCommandBuilder, type SlashCommandSubcommandBuilder } from 'discord.js';
import type { Services } from '../../../app/container.js';
import { shortId } from '../../../core/ids.js';
import { priorities, type Priority } from '../../../modules/projects/schema.js';
import type { Task } from '../../../modules/tasks/service.js';
import type { SlashCommand } from './types.js';

const prioIcon: Record<Priority, string> = { high: '🔴', medium: '🟡', low: '🟢' };
const prioLabels: Record<Priority, string> = { low: 'Basse', medium: 'Moyenne', high: 'Haute' };
const idOption = (s: SlashCommandSubcommandBuilder) => s.addStringOption((o) => o.setName('id').setDescription('Tâche').setRequired(true));

function line(t: Task, s: Services): string {
  const now = s.clock.now();
  const late = t.dueAt && new Date(t.dueAt) < now ? ' ⚠️ en retard' : '';
  const due = t.dueAt ? ` · ${s.tz.format(new Date(t.dueAt))}` : '';
  const est = t.estimateMin ? ` · ${t.estimateMin} min` : '';
  const state = t.status === 'doing' ? ' ▶️' : '';
  return `\`${shortId(t.id)}\` ${prioIcon[t.priority]}${state} ${t.parentId ? '↳ ' : ''}${t.title}${due}${est}${late}`;
}

export const tasksCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('taches')
    .setDescription('Gérer les tâches')
    .addSubcommand((s) =>
      s
        .setName('ajouter')
        .setDescription('Créer une tâche')
        .addStringOption((o) => o.setName('titre').setDescription('Titre').setRequired(true))
        .addStringOption((o) => o.setName('echeance').setDescription('2026-12-24, 18:00, +2h…'))
        .addStringOption((o) => o.setName('priorite').setDescription('Priorité').addChoices(...priorities.map((p) => ({ name: prioLabels[p], value: p }))))
        .addIntegerOption((o) => o.setName('estimation').setDescription('Durée estimée en minutes').setMinValue(1))
        .addStringOption((o) => o.setName('projet').setDescription('Projet (identifiant)'))
        .addStringOption((o) => o.setName('objectif').setDescription('Objectif (identifiant)'))
        .addStringOption((o) => o.setName('parent').setDescription('Tâche parente (sous-tâche)')),
    )
    .addSubcommand((s) =>
      s
        .setName('liste')
        .setDescription('Lister les tâches ouvertes')
        .addStringOption((o) =>
          o
            .setName('filtre')
            .setDescription('Filtre')
            .addChoices({ name: 'Aujourd’hui', value: 'today' }, { name: 'En retard', value: 'late' }, { name: 'Toutes', value: 'all' }),
        )
        .addStringOption((o) => o.setName('projet').setDescription('Projet (identifiant)')),
    )
    .addSubcommand((s) => idOption(s.setName('faite').setDescription('Marquer comme faite')))
    .addSubcommand((s) => idOption(s.setName('commencer').setDescription('Marquer comme en cours')))
    .addSubcommand((s) => idOption(s.setName('annuler').setDescription('Annuler une tâche'))),
  async run(o, s) {
    const sub = o.getSubcommand(false);
    const id = o.getString('id') ?? '';
    if (sub === 'ajouter') {
      const due = o.getString('echeance');
      const t = await s.tasks.create({
        title: o.getString('titre') ?? '',
        dueAt: due ? s.tz.parseDue(due, s.clock.now()) : undefined,
        priority: (o.getString('priorite') ?? undefined) as Priority | undefined,
        estimateMin: o.getInteger('estimation') ?? undefined,
        projectId: o.getString('projet') ?? undefined,
        goalId: o.getString('objectif') ?? undefined,
        parentId: o.getString('parent') ?? undefined,
      });
      return `Tâche ajoutée : ${line(t, s)}`;
    }
    if (sub === 'faite') return `✅ Faite : ${(await s.tasks.setStatus(id, 'done')).title}`;
    if (sub === 'commencer') return `▶️ En cours : ${(await s.tasks.setStatus(id, 'doing')).title}`;
    if (sub === 'annuler') return `✖️ Annulée : ${(await s.tasks.setStatus(id, 'cancelled')).title}`;
    const filter = o.getString('filtre') ?? 'all';
    const now = s.clock.now();
    const projectRef = o.getString('projet');
    const list = await s.tasks.list({
      projectId: projectRef ? (await s.projects.find(projectRef)).id : undefined,
      dueBefore: filter === 'today' ? s.tz.atLocal(s.tz.localDate(now), 23, 59) : filter === 'late' ? now : undefined,
    });
    return list.length ? list.slice(0, 40).map((t) => line(t, s)).join('\n') : 'Aucune tâche.';
  },
};
