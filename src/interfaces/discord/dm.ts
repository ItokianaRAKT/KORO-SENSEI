import type { Services } from '../../app/container.js';
import { isOwner } from '../../security/owner.js';
import type { OutgoingMessage } from '../../runtime/notifications/notifier.js';

export const NOT_OWNER_REPLY = 'Kuro-sensei ne répond qu’à son propriétaire.';
export const DM_CHANNEL = 'discord-dm';

export interface IncomingDm {
  /** Transport message id, used to answer each message once even if two processes receive it. */
  id: string;
  authorId: string;
  authorIsBot: boolean;
  isDm: boolean;
  content: string;
}

/** Decides the reply to a direct message. `null` means: ignore silently. */
export async function handleDm(
  msg: IncomingDm,
  services: Pick<Services, 'config' | 'orchestrator' | 'inbox'>,
): Promise<OutgoingMessage | null> {
  if (msg.authorIsBot || !msg.isDm) return null;
  if (!isOwner(msg.authorId, services.config.DISCORD_OWNER_ID)) return { content: NOT_OWNER_REPLY };
  const text = msg.content.trim();
  if (!text) return null;
  if (!(await services.inbox.claim(`discord:${msg.id}`))) return null;
  const turn = await services.orchestrator.handle(DM_CHANNEL, text);
  return {
    content: turn.reply,
    confirmations: turn.confirmations.map((c) => ({ id: c.id, summary: c.summary })),
  };
}
