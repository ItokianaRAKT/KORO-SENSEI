import { SlashCommandBuilder, type SlashCommandSubcommandBuilder } from 'discord.js';
import { shortId } from '../../../core/ids.js';
import { repeatOptions, type Repeat } from '../../../modules/reminders/service.js';
import type { SlashCommand } from './types.js';

const repeatLabels: Record<Repeat, string> = { none: 'Une fois', daily: 'Chaque jour', weekdays: 'En semaine', weekly: 'Chaque semaine' };
const idOption = (s: SlashCommandSubcommandBuilder) =>
  s.addStringOption((o) => o.setName('id').setDescription('Identifiant (8 caractères)').setRequired(true));

export const remindersCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('rappels')
    .setDescription('Gérer les rappels')
    .addSubcommand((s) =>
      s
        .setName('ajouter')
        .setDescription('Créer un rappel')
        .addStringOption((o) => o.setName('quand').setDescription('2026-12-24T18:00, 18:00, +30m, +2h, +1j').setRequired(true))
        .addStringOption((o) => o.setName('message').setDescription('Texte du rappel').setRequired(true))
        .addStringOption((o) =>
          o
            .setName('repetition')
            .setDescription('Répétition')
            .addChoices(...repeatOptions.map((r) => ({ name: repeatLabels[r], value: r }))),
        ),
    )
    .addSubcommand((s) => s.setName('liste').setDescription('Rappels actifs et en pause'))
    .addSubcommand((s) => idOption(s.setName('pause').setDescription('Mettre un rappel en pause')))
    .addSubcommand((s) => idOption(s.setName('reprendre').setDescription('Réactiver un rappel')))
    .addSubcommand((s) => idOption(s.setName('supprimer').setDescription('Supprimer un rappel'))),
  async run(o, s) {
    const sub = o.getSubcommand(false);
    const id = o.getString('id') ?? '';
    if (sub === 'ajouter') {
      const at = s.tz.parseWhen(o.getString('quand') ?? '', s.clock.now());
      const repeat = (o.getString('repetition') ?? 'none') as Repeat;
      const r = await s.reminders.create({ message: o.getString('message') ?? '', at, repeat });
      return `⏰ Rappel \`${shortId(r.id)}\` créé pour le ${s.tz.format(at)} (${repeatLabels[repeat].toLowerCase()}).`;
    }
    if (sub === 'pause') return `⏸️ Rappel en pause : ${(await s.reminders.pause(id)).message}`;
    if (sub === 'reprendre') return `▶️ Rappel réactivé : ${(await s.reminders.resume(id)).message}`;
    if (sub === 'supprimer') return `🗑️ Rappel supprimé : ${(await s.reminders.delete(id)).message}`;
    const list = await s.reminders.list();
    if (list.length === 0) return 'Aucun rappel actif.';
    return list
      .map((r) => {
        const when = r.status === 'paused' ? '⏸️ en pause' : r.nextAt ? s.tz.format(r.nextAt) : '—';
        return `\`${shortId(r.id)}\` · ${when}${r.recurrence ? ' 🔁' : ''} · ${r.message}`;
      })
      .join('\n');
  },
};
