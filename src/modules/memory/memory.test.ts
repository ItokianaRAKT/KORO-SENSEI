import { memories } from './schema.js';
import { describe, expect, it } from 'vitest';
import { createTestKit } from '../../testing/kit.js';
import { MemoryService } from './service.js';

const facts = (list: object[]) => JSON.stringify({ facts: list });

describe('MemoryService', () => {
  it('stores facts and recognises duplicates (exact and semantic)', async () => {
    const k = await createTestKit();
    const a = await k.memory.remember({ kind: 'preference', content: 'Il préfère travailler le matin.', importance: 3, source: 'explicit' });
    const b = await k.memory.remember({ kind: 'preference', content: 'il préfère travailler le matin', importance: 4, source: 'explicit' });
    const c = await k.memory.remember({ kind: 'preference', content: 'Le matin, il préfère travailler', importance: 2, source: 'explicit' });
    expect(a.duplicate).toBe(false);
    expect(b).toMatchObject({ duplicate: true, memory: { id: a.memory.id, importance: 4 } });
    expect(c.duplicate).toBe(true);
    expect(await k.memory.list()).toHaveLength(1);
  });

  it('supersedes a contradicted memory but keeps it for history', async () => {
    const k = await createTestKit();
    const old = await k.memory.remember({ kind: 'profile', content: 'Il habite à Tamatave.', importance: 4, source: 'explicit' });
    await k.memory.remember({ kind: 'profile', content: 'Il habite à Antananarivo.', importance: 4, source: 'explicit', replaces: old.memory.id.slice(0, 8) });
    expect((await k.memory.list()).map((m) => m.content)).toEqual(['Il habite à Antananarivo.']);
    expect(await k.db.$count(memories)).toBe(2);
  });

  it('semantic search ranks related memories; text fallback works without embeddings', async () => {
    const k = await createTestKit();
    await k.memory.remember({ kind: 'ambition', content: 'Il veut apprendre le japonais couramment.', importance: 4, source: 'explicit' });
    await k.memory.remember({ kind: 'skill', content: 'Il sait réparer les vélos.', importance: 3, source: 'explicit' });
    expect((await k.memory.search('apprendre japonais'))[0]?.content).toMatch(/japonais/);

    const plain = await createTestKit();
    const noEmb = new MemoryService(plain.db, plain.clock, plain.settings, plain.llm, undefined, plain.logger);
    await noEmb.remember({ kind: 'skill', content: 'Il sait réparer les vélos.', importance: 3, source: 'explicit' });
    expect((await noEmb.search('REPARER velo'))[0]?.content).toMatch(/vélos/);
  });

  it('auto-extracts filtered facts after a turn, without delaying the reply', async () => {
    const k = await createTestKit();
    await k.memory.setAutoExtract(true);
    const existing = await k.memory.remember({ kind: 'profile', content: 'Il est étudiant en droit.', importance: 4, source: 'explicit' });
    k.ai.push(
      'Bravo pour ce changement !',
      facts([
        { kind: 'profile', content: 'Il est développeur web depuis 2026.', importance: 5, replaces: existing.memory.id.slice(0, 8) },
        { kind: 'other', content: 'Il a dit bonjour.', importance: 1 },
      ]),
    );
    const r = await k.orchestrator.handle('dm', 'Je ne suis plus étudiant en droit, je suis devenu développeur web.');
    expect(r.reply).toBe('Bravo pour ce changement !');
    await k.orchestrator.idle();
    expect((await k.memory.list()).map((m) => m.content)).toEqual(['Il est développeur web depuis 2026.']);
    const extraction = k.ai.requests[1]!;
    expect(extraction).toMatchObject({ purpose: 'extraction', json: true });
    expect(extraction.messages[0]!.content).toContain('Il est étudiant en droit.');
  });

  it('ignores short messages, disabled extraction and malformed model output', async () => {
    const k = await createTestKit();
    await k.memory.setAutoExtract(true);
    expect(await k.memory.extractFrom('ok merci')).toEqual([]);
    k.ai.push('pas du json');
    expect(await k.memory.extractFrom('Je commence le piano la semaine prochaine.')).toEqual([]);
    await k.memory.setAutoExtract(false);
    expect(await k.memory.extractFrom('Je commence le piano la semaine prochaine.')).toEqual([]);
    expect(k.ai.requests).toHaveLength(1);
  });

  it('injects essential and relevant memories into the system prompt', async () => {
    const k = await createTestKit();
    await k.memory.remember({ kind: 'profile', content: 'Il s’appelle Rado.', importance: 5, source: 'explicit' });
    await k.memory.remember({ kind: 'ambition', content: 'Il veut courir un marathon.', importance: 3, source: 'explicit' });
    await k.memory.remember({ kind: 'skill', content: 'Il joue de la guitare.', importance: 2, source: 'explicit' });
    const prompt = await k.orchestrator.systemPrompt('Je veux courir ce marathon');
    expect(prompt).toContain('Il s’appelle Rado.');
    expect(prompt).toContain('marathon');
    expect(prompt).not.toContain('guitare');
  });

  it('reindexes memories missing vectors for the current model', async () => {
    const k = await createTestKit();
    await k.memory.remember({ kind: 'skill', content: 'Il code en TypeScript.', importance: 3, source: 'explicit' });
    await k.db.update(memories).set({ embedding: null, embeddingModel: null });
    expect(await k.memory.reindex()).toBe(1);
    expect(await k.memory.reindex()).toBe(0);
  });

  it('forget hides a memory; the AI tool requires confirmation', async () => {
    const k = await createTestKit();
    const m = await k.memory.remember({ kind: 'other', content: 'Secret.', importance: 3, source: 'explicit' });
    k.ai.push({ toolCalls: [{ name: 'memory_forget', args: { id: m.memory.id.slice(0, 8) } }] }, 'À confirmer.');
    const r = await k.orchestrator.handle('dm', 'oublie ça');
    expect(await k.memory.list()).toHaveLength(1);
    await k.tools.executeConfirmed(r.confirmations[0]!.id, true);
    expect(await k.memory.list()).toHaveLength(0);
  });
});
