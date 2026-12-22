import { SlashCommandBuilder } from 'discord.js';
import type { SlashCommand } from './types.js';

const levelChoices = [
  { name: 'auto — Koro agit seul', value: 'auto' },
  { name: 'confirm — Koro demande confirmation', value: 'confirm' },
  { name: 'propose — Koro suggère seulement', value: 'propose' },
];

export const autonomyCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('autonomie')
    .setDescription('Ce que Koro peut faire seul, et ses initiatives')
    .addSubcommand((s) => s.setName('voir').setDescription('Niveaux par capacité et état des initiatives'))
    .addSubcommand((s) =>
      s
        .setName('niveau')
        .setDescription('Changer le niveau d’une capacité')
        .addStringOption((o) => o.setName('capacite').setDescription('ex. calendar.write').setRequired(true))
        .addStringOption((o) => o.setName('niveau').setDescription('Niveau').setRequired(true).addChoices(...levelChoices)),
    )
    .addSubcommand((s) =>
      s
        .setName('defaut')
        .setDescription('Remettre une capacité à son niveau par défaut')
        .addStringOption((o) => o.setName('capacite').setDescription('Capacité').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('pause')
        .setDescription('Suspendre les initiatives (surveillance, routines, bilans)')
        .addIntegerOption((o) => o.setName('heures').setDescription('Durée (vide = jusqu’à reprise)').setMinValue(1)),
    )
    .addSubcommand((s) => s.setName('reprendre').setDescription('Reprendre les initiatives')),
  async run(o, s) {
    const sub = o.getSubcommand(false);
    if (sub === 'niveau') {
      const cap = o.getString('capacite') ?? '';
      await s.permissions.set(cap, o.getString('niveau') ?? '');
      await s.audit.record({ actor: 'user', action: 'permission_set', capability: cap, payload: { level: o.getString('niveau') }, result: 'ok' });
      return `🔐 ${cap} → ${o.getString('niveau')}`;
    }
    if (sub === 'defaut') {
      const cap = o.getString('capacite') ?? '';
      await s.permissions.reset(cap);
      await s.audit.record({ actor: 'user', action: 'permission_reset', capability: cap, result: 'ok' });
      return `🔐 ${cap} → niveau par défaut (${await s.permissions.level(cap)})`;
    }
    if (sub === 'pause') {
      const h = o.getInteger('heures');
      const until = h ? new Date(s.clock.now().getTime() + h * 3_600_000) : undefined;
      await s.autonomy.pauseInitiatives(until);
      return `⏸️ Initiatives suspendues ${until ? `jusqu’au ${s.tz.format(until)}` : 'jusqu’à `/autonomie reprendre`'}. Les rappels continuent.`;
    }
    if (sub === 'reprendre') {
      await s.autonomy.resumeInitiatives();
      return '▶️ Initiatives reprises.';
    }
    const paused = await s.autonomy.initiativesPausedUntil();
    const state = paused === null ? '▶️ actives' : paused === 'indefinite' ? '⏸️ suspendues jusqu’à reprise' : `⏸️ suspendues jusqu’au ${s.tz.format(paused)}`;
    const icon = { auto: '🟢', confirm: '🟡', propose: '⚪' } as const;
    const rows = (await s.permissions.list()).map((p) => `${icon[p.level]} \`${p.capability}\` ${p.level}${p.isDefault ? '' : ' (modifié)'}`);
    return [`**Initiatives** : ${state}`, '**Capacités** (🟢 auto · 🟡 confirmation · ⚪ suggestion) :', ...rows].join('\n');
  },
};
