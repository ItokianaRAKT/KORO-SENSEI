import { SlashCommandBuilder } from 'discord.js';
import type { TimeZone } from '../../../core/time.js';
import type { Dashboard } from '../../../runtime/dashboard.js';
import type { SlashCommand } from './types.js';

const bar = (p: number) => '▰'.repeat(Math.round(p / 10)) + '▱'.repeat(10 - Math.round(p / 10));

export function formatDashboard(d: Dashboard, tz: TimeZone): string {
  const t = d.today;
  const sys = d.system;
  const google = { connected: '🟢', error: '🔴 à reconnecter', disconnected: '⚪ non connecté', not_configured: '⚪ non configuré' }[sys.google];
  const ev = t.nextEvent && ('error' in t.nextEvent ? `indisponible (${t.nextEvent.error})` : `${tz.format(t.nextEvent.at)} ${t.nextEvent.title}`);
  return [
    '📋 **Tableau de bord**',
    '',
    '**Aujourd’hui**',
    `• Tâches : ${t.overdue} en retard · ${t.dueToday} à rendre`,
    `• Habitudes : ${t.habitsDone}/${t.habitsDue}`,
    ...(t.nextReminder ? [`• Prochain rappel : ${tz.format(t.nextReminder.at)} — ${t.nextReminder.message}`] : []),
    ...(ev ? [`• Prochain événement : ${ev}`] : []),
    ...(d.goals.length ? ['', '**Objectifs**', ...d.goals.map((g) => `• ${bar(g.percent)} ${g.percent} % ${g.title}`)] : []),
    '',
    `**Projets** : ${d.projects.active} actif(s)${d.projects.idle.length ? ` · à l’arrêt : ${d.projects.idle.join(', ')}` : ''}`,
    `**IA aujourd’hui** : ${d.ai.calls} appel(s), ${d.ai.tokens} jetons${d.ai.errors ? `, ${d.ai.errors} erreur(s)` : ''} · reste ${d.ai.remaining === Infinity ? 'illimité' : d.ai.remaining}`,
    '',
    '**Système**',
    `• Initiatives : ${sys.initiatives === null ? '▶️ actives' : sys.initiatives === 'indefinite' ? '⏸️ suspendues' : `⏸️ jusqu’au ${tz.format(sys.initiatives)}`}${sys.notificationsPausedUntil ? ` · notifications en pause jusqu’au ${tz.format(sys.notificationsPausedUntil)}` : ''}`,
    `• Google : ${google} · Notion : ${sys.notion ? '🟢' : '⚪'}`,
    `• Dernier cycle de surveillance : ${sys.lastCycle ? sys.lastCycle.replace('T', ' ') + 'h' : 'aucun'}`,
    `• Jobs : ${sys.failedJobs ? `❌ ${sys.failedJobs} en échec` : '✅ aucun échec'}${sys.errors24h ? ` · ${sys.errors24h} erreur(s) en 24 h` : ''}`,
  ].join('\n');
}

export const dashboardCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('dashboard').setDescription('Vue d’ensemble : journée, objectifs, IA, intégrations et santé'),
  run: async (_o, s) => formatDashboard(await s.dashboard.build(), s.tz),
};
