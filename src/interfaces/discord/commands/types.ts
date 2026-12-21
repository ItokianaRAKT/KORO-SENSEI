import type { RESTPostAPIChatInputApplicationCommandsJSONBody } from 'discord.js';
import type { Services } from '../../../app/container.js';
import type { OutgoingMessage } from '../../../runtime/notifications/notifier.js';

/** The subset of interaction options commands read: easy to fake in tests. */
export interface CommandOptions {
  getSubcommand(required: false): string | null;
  getString(name: string): string | null;
  getInteger(name: string): number | null;
  getBoolean(name: string): boolean | null;
}

export type CommandReply = string | OutgoingMessage;

export interface SlashCommand {
  data: { name: string; description: string; toJSON(): RESTPostAPIChatInputApplicationCommandsJSONBody };
  run(options: CommandOptions, services: Services): Promise<CommandReply> | CommandReply;
}
