import { SlashCommandBuilder } from 'discord.js';
import { DM_CHANNEL } from '../dm.js';
import type { SlashCommand } from './types.js';

export const resetCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('reset').setDescription('Commencer une nouvelle conversation (contexte vidé)'),
  async run(_o, s) {
    await s.conversations.reset(DM_CHANNEL);
    return 'Nouvelle conversation. Le contexte récent est vidé ; les données enregistrées restent intactes.';
  },
};
