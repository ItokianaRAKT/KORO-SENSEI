import { SlashCommandBuilder, type SlashCommandSubcommandBuilder } from 'discord.js';
import { shortId } from '../../../core/ids.js';
import type { WatchFrequency } from '../../../modules/watch/schema.js';
import type { SlashCommand } from './types.js';

const idOption = (s: SlashCommandSubcommandBuilder) => s.addStringOption((o) => o.setName('id').setDescription('Veille').setRequired(true));

export const watchCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('veille')
    .setDescription('Veille web persistante')
    .addSubcommand((s) =>
      s
        .setName('ajouter')
        .setDescription('Surveiller un sujet')
        .addStringOption((o) => o.setName('sujet').setDescription('Requête de veille').setRequired(true))
        .addStringOption((o) =>
          o.setName('frequence').setDescription('Fréquence').setRequired(true).addChoices({ name: 'Quotidienne', value: 'daily' }, { name: 'Hebdomadaire (lundi)', value: 'weekly' }),
        )
        .addIntegerOption((o) => o.setName('heure').setDescription('Heure locale (0-23, défaut 9)').setMinValue(0).setMaxValue(23)),
    )
    .addSubcommand((s) => s.setName('liste').setDescription('Veilles configurées'))
    .addSubcommand((s) => idOption(s.setName('lancer').setDescription('Vérifier maintenant')))
    .addSubcommand((s) => idOption(s.setName('pause').setDescription('Suspendre')))
    .addSubcommand((s) => idOption(s.setName('reprendre').setDescription('Reprendre')))
    .addSubcommand((s) => idOption(s.setName('supprimer').setDescription('Supprimer'))),
  async run(o, s) {
    const sub = o.getSubcommand(false);
    const id = o.getString('id') ?? '';
    if (sub === 'ajouter') {
      const t = await s.watch.create({ query: o.getString('sujet') ?? '', frequency: o.getString('frequence') as WatchFrequency, hour: o.getInteger('heure') ?? undefined });
      return `📡 Veille \`${shortId(t.id)}\` créée : « ${t.query} », ${t.frequency === 'daily' ? 'chaque jour' : 'chaque lundi'} à ${t.hour}h.`;
    }
    if (sub === 'lancer') {
      const n = await s.watch.run(id, `manual:${s.clock.now().toISOString()}`);
      return n ? `${n} nouveauté(s) : le résumé arrive en notification.` : 'Rien de nouveau.';
    }
    if (sub === 'pause') return `⏸️ Veille suspendue : ${(await s.watch.setActive(id, false)).query}`;
    if (sub === 'reprendre') return `▶️ Veille reprise : ${(await s.watch.setActive(id, true)).query}`;
    if (sub === 'supprimer') return `🗑️ Veille supprimée : ${(await s.watch.delete(id)).query}`;
    const list = await s.watch.list();
    return list.length
      ? list
          .map(
            (t) =>
              `${t.active ? '📡' : '⏸️'} \`${shortId(t.id)}\` ${t.query} · ${t.frequency === 'daily' ? 'quotidienne' : 'hebdo'} ${t.hour}h${t.lastRunAt ? ` · dernière : ${s.tz.format(new Date(t.lastRunAt))}` : ''}`,
          )
          .join('\n')
      : 'Aucune veille.';
  },
};
