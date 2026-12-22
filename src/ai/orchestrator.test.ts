import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { silentLogger } from '../core/logger.js';
import { UserError } from '../core/errors.js';
import { createTestKit } from '../testing/kit.js';
import { MISSING_PERSONALITY_WARNING, PersonalitySource } from './personality.js';
import { AiError } from './provider/types.js';
import { defineTool } from './tools.js';

async function kitWithNotes() {
  const kit = await createTestKit();
  const notes: string[] = [];
  kit.tools.register(
    defineTool({
      name: 'note_add',
      description: 'Ajoute une note',
      capability: 'note.add',
      defaultLevel: 'auto',
      schema: z.object({ text: z.string() }),
      summary: (a) => `Ajouter la note « ${a.text} »`,
      run: (a) => {
        if (a.text === 'boom') throw new UserError('refusé');
        notes.push(a.text);
        return { count: notes.length };
      },
    }),
    defineTool({
      name: 'note_wipe',
      description: 'Efface les notes',
      capability: 'note.wipe',
      defaultLevel: 'confirm',
      schema: z.object({}),
      summary: () => 'Effacer toutes les notes',
      run: () => {
        notes.length = 0;
      },
    }),
  );
  return { ...kit, notes };
}

describe('Orchestrator', () => {
  it('runs a tool-calling loop and persists the conversation', async () => {
    const k = await kitWithNotes();
    k.ai.push({ toolCalls: [{ name: 'note_add', args: { text: 'acheter du riz' } }] }, 'Note ajoutée.');
    const r = await k.orchestrator.handle('dm', 'note: acheter du riz');
    expect(r.reply).toBe('Note ajoutée.');
    expect(k.notes).toEqual(['acheter du riz']);
    const second = k.ai.requests[1]!;
    expect(second.messages.at(-1)).toMatchObject({ role: 'tool', name: 'note_add', content: '{"count":1}' });
    expect(second.tools?.map((t) => t.name)).toEqual(expect.arrayContaining(['note_add', 'note_wipe']));
    expect(second.tools?.[0]?.parameters).not.toHaveProperty('$schema');

    k.ai.push('Rebonjour');
    await k.orchestrator.handle('dm', 'salut');
    expect(k.ai.requests[2]!.messages).toHaveLength(5); // user, assistant+call, tool, assistant, user
  });

  it('returns tool errors and invalid arguments to the model instead of crashing', async () => {
    const k = await kitWithNotes();
    k.ai.push(
      { toolCalls: [{ name: 'note_add', args: { text: 'boom' } }, { name: 'note_add', args: {} }, { name: 'nope', args: {} }] },
      'ok',
    );
    await k.orchestrator.handle('dm', 'x');
    const results = k.ai.requests[1]!.messages.filter((m) => m.role === 'tool').map((m) => m.content);
    expect(results[0]).toContain('refusé');
    expect(results[1]).toContain('Arguments invalides');
    expect(results[2]).toContain('Outil inconnu');
  });

  it('defers confirm-level tools and executes them once approved', async () => {
    const k = await kitWithNotes();
    k.notes.push('a');
    k.ai.push({ toolCalls: [{ name: 'note_wipe', args: {} }] }, 'Je dois avoir ta confirmation.');
    const r = await k.orchestrator.handle('dm', 'efface tout');
    expect(k.notes).toEqual(['a']);
    expect(r.confirmations).toHaveLength(1);
    const id = r.confirmations[0]!.id;
    expect(await k.tools.executeConfirmed(id, true)).toContain('Fait : Effacer toutes les notes');
    expect(k.notes).toEqual([]);
    await expect(k.tools.executeConfirmed(id, true)).rejects.toThrow(/déjà traitée/);
  });

  it('reports a failed confirmed action as a failure, not as done', async () => {
    const k = await createTestKit();
    k.ai.push({ toolCalls: [{ name: 'calendar_create', args: { title: 'Réunion', start: '2026-12-22T08:00', end: '2026-12-22T09:00' } }] }, 'À confirmer.');
    k.fakeCalendar.create = async () => {
      throw new UserError('Google : non configuré');
    };
    const r = await k.orchestrator.handle('dm', 'réunion demain 8h');
    expect(await k.tools.executeConfirmed(r.confirmations[0]!.id, true)).toBe('Échec : Créer l’événement « Réunion » (2026-12-22T08:00 → 2026-12-22T09:00)\nGoogle : non configuré');
  });

  it('never executes propose-level tools', async () => {
    const k = await kitWithNotes();
    await k.permissions.set('note.add', 'propose');
    k.ai.push({ toolCalls: [{ name: 'note_add', args: { text: 'x' } }] }, 'Je te propose…');
    await k.orchestrator.handle('dm', 'x');
    expect(k.notes).toEqual([]);
    expect(k.ai.requests[1]!.messages.at(-1)?.content).toContain('not_permitted');
  });

  it('stops runaway tool loops', async () => {
    const k = await kitWithNotes();
    for (let i = 0; i < 8; i++) k.ai.push({ toolCalls: [{ name: 'note_add', args: { text: `${i}` } }] });
    const r = await k.orchestrator.handle('dm', 'x');
    expect(r.reply).toMatch(/interrompu/);
  });

  it('turns AI errors into readable replies', async () => {
    const k = await kitWithNotes();
    k.ai.push(() => {
      throw new AiError('quota', 'rate_limit');
    });
    expect((await k.orchestrator.handle('dm', 'x')).reply).toMatch(/limite les requêtes/);
  });

  it('reset starts an empty context', async () => {
    const k = await kitWithNotes();
    k.ai.push('a', 'b');
    await k.orchestrator.handle('dm', 'un');
    await k.store.reset('dm');
    await k.orchestrator.handle('dm', 'deux');
    expect(k.ai.requests[1]!.messages).toEqual([{ role: 'user', content: 'deux' }]);
  });

  it('includes context providers and the personality only when provided', async () => {
    const k = await kitWithNotes();
    k.orchestrator.addContextProvider(async (t) => `Contexte pour ${t}`);
    const p1 = await k.orchestrator.systemPrompt('riz');
    expect(p1).toContain('Contexte pour riz');
    expect(p1).toContain('fuseau Indian/Antananarivo');
    expect(p1).not.toContain('Personnalité');
  });
});

describe('OWNER_PROFILE', () => {
  it('reaches the conversation and the routines together with the personality', async () => {
    const k = await createTestKit(undefined, { OWNER_PROFILE: 'Prénom : Test\nÉtudiant', PERSONALITY_TEXT: 'Sévère mais juste.' });
    k.ai.push('Bonjour', 'Conseil');
    await k.orchestrator.handle('dm', 'salut');
    await k.routines.compose('briefing', '2026-12-21');
    expect(k.ai.requests).toHaveLength(2);
    for (const r of k.ai.requests) {
      expect(r.system).toContain('Prénom : Test\nÉtudiant');
      expect(r.system).toContain('Sévère mais juste.');
    }
  });
});

describe('PersonalitySource', () => {
  it('warns once when missing and loads the file when present', async () => {
    const warnings: string[] = [];
    const logger = { ...silentLogger, warn: (_o: unknown, msg: string) => warnings.push(msg) } as unknown as typeof silentLogger;
    const k = await createTestKit();
    const path = k.config.PERSONALITY_PATH;
    const p = new PersonalitySource(path, logger);
    expect(p.get()).toBeUndefined();
    expect(p.get()).toBeUndefined();
    expect(warnings).toEqual([MISSING_PERSONALITY_WARNING]);
    writeFileSync(path, 'Sévère mais juste.\n');
    expect(p.get()).toBe('Sévère mais juste.');
  });
});
