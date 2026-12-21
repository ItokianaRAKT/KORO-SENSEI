import { SlashCommandBuilder, type SlashCommandSubcommandBuilder } from 'discord.js';
import { shortId } from '../../../core/ids.js';
import type { SlashCommand } from './types.js';

const idOption = (s: SlashCommandSubcommandBuilder) => s.addStringOption((o) => o.setName('id').setDescription('Engagement').setRequired(true));

export const commitmentsCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('engagements')
    .setDescription('Suivre ses engagements')
    .addSubcommand((s) =>
      s
        .setName('ajouter')
        .setDescription('Enregistrer un engagement (rappels 24 h et 1 h avant)')
        .addStringOption((o) => o.setName('description').setDescription('Ce que tu as promis').setRequired(true))
        .addStringOption((o) => o.setName('echeance').setDescription('2026-12-24T18:00, 2026-12-24, +2j…'))
        .addStringOption((o) => o.setName('envers').setDescription('Envers qui'))
        .addStringOption((o) => o.setName('contexte').setDescription('Contexte')),
    )
    .addSubcommand((s) => s.setName('liste').setDescription('Engagements ouverts'))
    .addSubcommand((s) => idOption(s.setName('tenu').setDescription('Marquer comme tenu')))
    .addSubcommand((s) => idOption(s.setName('annuler').setDescription('Annuler un engagement')))
    .addSubcommand((s) =>
      idOption(s.setName('reporter').setDescription('Changer l’échéance')).addStringOption((o) =>
        o.setName('echeance').setDescription('Nouvelle échéance').setRequired(true),
      ),
    ),
  async run(o, s) {
    const sub = o.getSubcommand(false);
    const id = o.getString('id') ?? '';
    const due = o.getString('echeance');
    const dueAt = due ? s.tz.parseDue(due, s.clock.now()) : undefined;
    if (sub === 'ajouter') {
      const c = await s.commitments.create({
        description: o.getString('description') ?? '',
        dueAt,
        counterpart: o.getString('envers') ?? undefined,
        context: o.getString('contexte') ?? undefined,
      });
      const reminders = (await s.reminders.forTarget('commitment', c.id)).length;
      return `🤝 Engagement \`${shortId(c.id)}\` enregistré${dueAt ? ` pour le ${s.tz.format(dueAt)}` : ''} (${reminders} rappel(s)).`;
    }
    if (sub === 'tenu') return `✅ Engagement tenu : ${(await s.commitments.setStatus(id, 'done')).description}`;
    if (sub === 'annuler') return `✖️ Engagement annulé : ${(await s.commitments.setStatus(id, 'cancelled')).description}`;
    if (sub === 'reporter') {
      const c = await s.commitments.reschedule(id, dueAt ?? null);
      return `📅 Nouvelle échéance pour « ${c.description} » : ${c.dueAt ? s.tz.format(new Date(c.dueAt)) : 'aucune'}.`;
    }
    const list = await s.commitments.list();
    if (list.length === 0) return 'Aucun engagement ouvert.';
    return list
      .map(
        (c) =>
          `${c.late ? '⚠️' : '🤝'} \`${shortId(c.id)}\` ${c.description}${c.counterpart ? ` · envers ${c.counterpart}` : ''}${c.dueAt ? ` · ${s.tz.format(new Date(c.dueAt))}` : ''}${c.late ? ' · **en retard**' : ''}`,
      )
      .join('\n');
  },
};
