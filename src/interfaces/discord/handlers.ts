import type { Services } from '../../app/container.js';
import { errorMessage, UserError } from '../../core/errors.js';
import type { OutgoingMessage } from '../../runtime/notifications/notifier.js';
import { isOwner } from '../../security/owner.js';
import { commands } from './commands/index.js';
import type { CommandOptions } from './commands/types.js';
import { DM_CHANNEL, NOT_OWNER_REPLY } from './dm.js';
import { confirmationReply, parseConfirmId } from './format.js';

function failure(err: unknown, services: Services, context: string): OutgoingMessage {
  if (err instanceof UserError) return { content: err.message };
  services.logger.error({ err, context }, 'Discord handler failed');
  return { content: `Erreur interne (${errorMessage(err)}). Les détails sont dans les logs.` };
}

export async function handleCommand(
  name: string,
  userId: string,
  options: CommandOptions,
  services: Services,
): Promise<OutgoingMessage> {
  if (!isOwner(userId, services.config.DISCORD_OWNER_ID)) return { content: NOT_OWNER_REPLY };
  const command = commands.find((c) => c.data.name === name);
  if (!command) return { content: `Commande inconnue : /${name}` };
  const action = `/${[name, options.getSubcommand(false)].filter(Boolean).join(' ')}`;
  try {
    const out = await command.run(options, services);
    await services.audit.record({ actor: 'user', action, result: 'ok' });
    return typeof out === 'string' ? { content: out } : out;
  } catch (err) {
    await services.audit.record({ actor: 'user', action, result: 'error' });
    return failure(err, services, action);
  }
}

/** Approve/reject buttons. Returns null for buttons this handler does not own. */
export async function handleButton(customId: string, userId: string, services: Services): Promise<OutgoingMessage | null> {
  const parsed = parseConfirmId(customId);
  if (!parsed) return null;
  if (!isOwner(userId, services.config.DISCORD_OWNER_ID)) return { content: NOT_OWNER_REPLY };
  try {
    return { content: confirmationReply(await services.orchestrator.confirm(DM_CHANNEL, parsed.id, parsed.approve)) };
  } catch (err) {
    return failure(err, services, 'confirmation');
  }
}
