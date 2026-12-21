import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import type { OutgoingMessage } from '../../runtime/notifications/notifier.js';

const LIMIT = 2000;

/** Splits text into Discord-sized chunks, preferring line breaks. */
export function splitMessage(text: string, limit = LIMIT): string[] {
  const chunks: string[] = [];
  let rest = text.trim() || '…';
  while (rest.length > limit) {
    let cut = rest.lastIndexOf('\n', limit);
    if (cut < limit / 2) cut = rest.lastIndexOf(' ', limit);
    if (cut < limit / 2) cut = limit;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut).trimStart();
  }
  chunks.push(rest);
  return chunks;
}

export const confirmId = (id: string, approve: boolean) => `confirm:${id}:${approve ? 'yes' : 'no'}`;

export function parseConfirmId(customId: string): { id: string; approve: boolean } | undefined {
  const m = /^confirm:(.+):(yes|no)$/.exec(customId);
  return m ? { id: m[1] as string, approve: m[2] === 'yes' } : undefined;
}

/** Discord payloads for a message: text chunks, confirmation buttons on the last one (5 rows max). */
export function toDiscordPayloads(msg: OutgoingMessage) {
  const chunks = splitMessage(msg.content);
  const confirmations = msg.confirmations ?? [];
  const rows = confirmations.slice(0, 5).map((c, i) =>
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(confirmId(c.id, true))
        .setLabel(`✅ ${confirmations.length > 1 ? `${i + 1}. ` : ''}${c.summary}`.slice(0, 80))
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(confirmId(c.id, false)).setLabel('Annuler').setStyle(ButtonStyle.Secondary),
    ),
  );
  return chunks.map((content, i) => ({ content, components: i === chunks.length - 1 ? rows : [] }));
}

/** The owner sees the verdict (and the reason or link), not the raw tool JSON kept for the AI. */
export function confirmationReply(outcome: string): string {
  const [head = '', ...rest] = outcome.split('\n');
  const body = rest.join('\n');
  if (!head.startsWith('Fait')) return outcome;
  const link = /"link":"(https:[^"]+)"/.exec(body)?.[1];
  return link ? `${head}\n${link}` : head;
}
