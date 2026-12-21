import type { CommandOptions } from '../interfaces/discord/commands/types.js';

/** Fake slash-command options. */
export function fakeOptions(sub: string | null = null, values: Record<string, string | number | boolean> = {}): CommandOptions {
  const get = <T>(name: string) => (values[name] ?? null) as T | null;
  return {
    getSubcommand: () => sub,
    getString: (n) => get<string>(n),
    getInteger: (n) => get<number>(n),
    getBoolean: (n) => get<boolean>(n),
  };
}
