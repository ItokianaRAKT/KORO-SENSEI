import { ApplicationIntegrationType, InteractionContextType, REST, Routes } from 'discord.js';
import { loadConfig, requireKeys } from '../src/core/config.js';
import { commands } from '../src/interfaces/discord/commands/index.js';

const config = loadConfig();
requireKeys(config, ['DISCORD_TOKEN', 'DISCORD_APP_ID'], 'Command registration');
const body = commands.map((c) => ({
  ...c.data.toJSON(),
  contexts: [InteractionContextType.BotDM, InteractionContextType.Guild, InteractionContextType.PrivateChannel],
  integration_types: [ApplicationIntegrationType.GuildInstall, ApplicationIntegrationType.UserInstall],
}));
const rest = new REST().setToken(config.DISCORD_TOKEN as string);
await rest.put(Routes.applicationCommands(config.DISCORD_APP_ID as string), { body });
console.log(`Registered ${body.length} commands: ${commands.map((c) => '/' + c.data.name).join(' ')}`);
