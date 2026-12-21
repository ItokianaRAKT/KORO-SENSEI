import { SlashCommandBuilder } from 'discord.js';
import type { SlashCommand } from './types.js';

const icons = { pending: '⏳', sending: '📤', sent: '✅', failed: '❌' } as const;

export const notificationsCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('notifications')
    .setDescription('Historique, pause et reprise des notifications')
    .addSubcommand((s) => s.setName('historique').setDescription('Dernières notifications et leur état'))
    .addSubcommand((s) =>
      s
        .setName('pause')
        .setDescription('Mettre les notifications en attente')
        .addIntegerOption((o) => o.setName('heures').setDescription('Durée (vide = jusqu’à reprise)').setMinValue(1)),
    )
    .addSubcommand((s) => s.setName('reprendre').setDescription('Reprendre et envoyer les notifications en attente')),
  async run(o, s) {
    const sub = o.getSubcommand(false);
    if (sub === 'pause') {
      const hours = o.getInteger('heures');
      const until = hours ? new Date(s.clock.now().getTime() + hours * 3_600_000) : undefined;
      await s.notifications.pause(until);
      return until
        ? `Notifications en pause jusqu’au ${s.tz.format(until)}. Elles seront envoyées ensuite.`
        : 'Notifications en pause jusqu’à `/notifications reprendre`.';
    }
    if (sub === 'reprendre') {
      await s.notifications.resume();
      return 'Notifications reprises. Les messages en attente partent maintenant.';
    }
    const rows = await s.notifications.history(15);
    const paused = await s.notifications.pausedUntil();
    const head = paused ? `⏸️ En pause jusqu’au ${s.tz.format(paused)}\n` : '';
    if (rows.length === 0) return `${head}Aucune notification pour l’instant.`;
    return (
      head +
      rows
        .map((n) => {
          const err = n.status === 'failed' || (n.status === 'pending' && n.error) ? ` — ${n.error}` : '';
          return `${icons[n.status]} ${s.tz.format(new Date(n.createdAt))} · ${n.kind} · ${n.content.slice(0, 60)}${err}`;
        })
        .join('\n')
    );
  },
};
