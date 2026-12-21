import { ChannelType, Client, Events, GatewayIntentBits, type Interaction, type Message, MessageFlags, Partials } from 'discord.js';
import type { Services } from '../../app/container.js';
import type { Notifier, OutgoingMessage } from '../../runtime/notifications/notifier.js';
import { handleDm } from './dm.js';
import { toDiscordPayloads } from './format.js';
import { handleButton, handleCommand } from './handlers.js';

/** Sends to the owner's DMs. */
export class DiscordNotifier implements Notifier {
  constructor(
    private readonly client: Client,
    private readonly ownerId: string,
  ) {}

  async send(message: OutgoingMessage, idempotencyKey?: string): Promise<{ id: string }> {
    const user = await this.client.users.fetch(this.ownerId);
    let lastId = '';
    for (const [i, payload] of toDiscordPayloads(message).entries()) {
      // enforceNonce: Discord returns the existing message instead of posting a duplicate
      // when the same nonce is reused within a few minutes (retry after a crash or timeout).
      const nonce = idempotencyKey ? { nonce: `${idempotencyKey}-${i}`, enforceNonce: true } : {};
      lastId = (await user.send({ ...payload, ...nonce })).id;
    }
    return { id: lastId };
  }
}

/** Thin adapter: translate Discord events to handlers, send results back. No business logic here. */
export async function startDiscord(services: Services, token: string, ownerId: string) {
  const { logger } = services;
  const client = new Client({
    intents: [GatewayIntentBits.DirectMessages],
    partials: [Partials.Channel], // DM channels are not cached before the first message
  });

  // Handlers never reject: every error is caught, logged and answered.
  client.on(Events.MessageCreate, (m) => void onMessage(m));
  async function onMessage(m: Message) {
    try {
      const reply = await handleDm(
        { id: m.id, authorId: m.author.id, authorIsBot: m.author.bot, isDm: m.channel.type === ChannelType.DM, content: m.content },
        services,
      );
      if (!reply) return;
      if (m.channel.isSendable()) await m.channel.sendTyping();
      for (const payload of toDiscordPayloads(reply)) await m.reply(payload);
    } catch (err) {
      logger.error({ err }, 'Failed to answer a DM');
      await m.reply('Erreur interne : ta demande n’a pas pu être traitée.').catch(() => undefined);
    }
  }

  client.on(Events.InteractionCreate, (i) => void onInteraction(i));
  async function onInteraction(i: Interaction) {
    try {
      if (i.isChatInputCommand()) {
        await i.deferReply();
        const out = await handleCommand(i.commandName, i.user.id, i.options, services);
        const [first, ...rest] = toDiscordPayloads(out);
        await i.editReply(first ?? { content: '…' });
        for (const p of rest) await i.followUp(p);
      } else if (i.isButton()) {
        const out = await handleButton(i.customId, i.user.id, services);
        if (!out) return;
        await i.update({ components: [] }); // remove buttons: the decision is final
        await i.followUp({ content: out.content.slice(0, 2000) });
      }
    } catch (err) {
      logger.error({ err }, 'Interaction failed');
      if (i.isRepliable() && !i.replied)
        await i.reply({ content: 'Erreur interne.', flags: MessageFlags.Ephemeral }).catch(() => undefined);
    }
  }

  client.once(Events.ClientReady, (c) => logger.info({ user: c.user.tag }, 'Discord connected'));
  await client.login(token);
  return { client, notifier: new DiscordNotifier(client, ownerId), stop: () => client.destroy() };
}
