import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { defineTool } from '../../ai/tools.js';
import { fakeOptions } from '../../testing/commands.js';
import { createTestKit, OWNER_ID } from '../../testing/kit.js';
import { handleDm, NOT_OWNER_REPLY } from './dm.js';
import { confirmId, parseConfirmId, splitMessage, toDiscordPayloads } from './format.js';
import { handleButton, handleCommand } from './handlers.js';

let messageId = 0;
const dm = (content: string, authorId = OWNER_ID) => ({ id: `m${++messageId}`, authorId, authorIsBot: false, isDm: true, content });

describe('DM handling', () => {
  it('answers the owner through the orchestrator', async () => {
    const k = await createTestKit();
    k.ai.push('Bonjour !');
    expect(await handleDm(dm('salut'), k)).toEqual({ content: 'Bonjour !', confirmations: [] });
  });

  it('refuses other users without calling the AI', async () => {
    const k = await createTestKit();
    expect(await handleDm(dm('salut', 'stranger'), k)).toEqual({ content: NOT_OWNER_REPLY });
    expect(k.ai.requests).toHaveLength(0);
  });

  it('ignores bots, guild messages and empty messages', async () => {
    const k = await createTestKit();
    expect(await handleDm({ ...dm('x'), authorIsBot: true }, k)).toBeNull();
    expect(await handleDm({ ...dm('x'), isDm: false }, k)).toBeNull();
    expect(await handleDm(dm('   '), k)).toBeNull();
  });
});

describe('slash commands', () => {
  it('/help lists commands, /reset clears context', async () => {
    const k = await createTestKit();
    expect((await handleCommand('help', OWNER_ID, fakeOptions(), k)).content).toContain('/reset');
    k.ai.push('a', 'b');
    await handleDm(dm('un'), k);
    await handleCommand('reset', OWNER_ID, fakeOptions(), k);
    await handleDm(dm('deux'), k);
    expect(k.ai.requests[1]!.messages).toHaveLength(1);
  });

  it('refuses non-owners and unknown commands', async () => {
    const k = await createTestKit();
    expect((await handleCommand('help', 'x', fakeOptions(), k)).content).toBe(NOT_OWNER_REPLY);
    expect((await handleCommand('nope', OWNER_ID, fakeOptions(), k)).content).toMatch(/inconnue/);
  });
});

describe('confirmation buttons', () => {
  it('executes on approval, only for the owner, only once', async () => {
    const k = await createTestKit();
    let wiped = 0;
    k.tools.register(
      defineTool({
        name: 'wipe',
        description: 'wipe',
        capability: 'x.wipe',
        defaultLevel: 'confirm',
        schema: z.object({}),
        summary: () => 'Tout effacer',
        run: () => void wiped++,
      }),
    );
    k.ai.push({ toolCalls: [{ name: 'wipe', args: {} }] }, 'Confirme ?');
    const reply = await handleDm(dm('efface'), k);
    const id = reply!.confirmations![0]!.id;
    expect(await handleButton(confirmId(id, true), 'stranger', k)).toEqual({ content: NOT_OWNER_REPLY });
    expect((await handleButton(confirmId(id, true), OWNER_ID, k))!.content).toMatch(/^Fait/);
    expect((await handleButton(confirmId(id, true), OWNER_ID, k))!.content).toMatch(/déjà traitée/);
    expect(wiped).toBe(1);
    expect(await handleButton('other:button', OWNER_ID, k)).toBeNull();
  });
});

describe('formatting', () => {
  it('splits long text under the Discord limit', () => {
    const parts = splitMessage(('ligne '.repeat(50) + '\n').repeat(20), 2000);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= 2000)).toBe(true);
    expect(splitMessage('')).toEqual(['…']);
  });

  it('round-trips confirm ids and puts buttons on the last chunk', () => {
    expect(parseConfirmId(confirmId('abc-1', false))).toEqual({ id: 'abc-1', approve: false });
    const payloads = toDiscordPayloads({ content: 'x'.repeat(4500), confirmations: [{ id: 'a', summary: 's' }] });
    expect(payloads.map((p) => p.components.length)).toEqual([0, 0, 1]);
  });
});
