import { SlashCommandBuilder } from 'discord.js';
import { routineKinds, type RoutineKind } from '../../../runtime/routines/service.js';
import type { SlashCommand } from './types.js';

const names: Record<RoutineKind, string> = { briefing: 'Briefing du matin', review: 'Bilan du soir' };
const choices = routineKinds.map((k) => ({ name: names[k], value: k }));

export const routinesCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('routines')
    .setDescription('Briefing du matin et bilan du soir')
    .addSubcommand((s) => s.setName('voir').setDescription('Horaires et état'))
    .addSubcommand((s) =>
      s
        .setName('regler')
        .setDescription('Changer l’heure ou activer/désactiver')
        .addStringOption((o) => o.setName('routine').setDescription('Routine').setRequired(true).addChoices(...choices))
        .addIntegerOption((o) => o.setName('heure').setDescription('Heure locale (0-23)').setMinValue(0).setMaxValue(23))
        .addIntegerOption((o) => o.setName('minute').setDescription('Minute (0-59)').setMinValue(0).setMaxValue(59))
        .addBooleanOption((o) => o.setName('active').setDescription('Activée ?')),
    )
    .addSubcommand((s) =>
      s
        .setName('maintenant')
        .setDescription('Afficher la routine tout de suite')
        .addStringOption((o) => o.setName('routine').setDescription('Routine').setRequired(true).addChoices(...choices)),
    ),
  async run(o, s) {
    const sub = o.getSubcommand(false);
    const kind = o.getString('routine') as RoutineKind;
    if (sub === 'regler') {
      const c = await s.routines.configure(kind, {
        ...(o.getInteger('heure') !== null ? { hour: o.getInteger('heure') as number } : {}),
        ...(o.getInteger('minute') !== null ? { minute: o.getInteger('minute') as number } : {}),
        ...(o.getBoolean('active') !== null ? { enabled: o.getBoolean('active') as boolean } : {}),
      });
      return `${names[kind]} : ${c.enabled ? `chaque jour à ${String(c.hour).padStart(2, '0')}:${String(c.minute).padStart(2, '0')}` : 'désactivé'}.`;
    }
    if (sub === 'maintenant') return s.routines.compose(kind, s.tz.localDate(s.clock.now()));
    const c = await s.routines.config();
    return routineKinds.map((k) => `• ${names[k]} : ${c[k].enabled ? `${String(c[k].hour).padStart(2, '0')}:${String(c[k].minute).padStart(2, '0')}` : 'désactivé'}`).join('\n');
  },
};
