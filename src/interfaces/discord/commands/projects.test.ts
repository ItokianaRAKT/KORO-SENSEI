import { describe, expect, it } from 'vitest';
import { fakeOptions } from '../../../testing/commands.js';
import { createTestKit, OWNER_ID } from '../../../testing/kit.js';
import { handleCommand } from '../handlers.js';

describe('/projets', () => {
  it('creates, adds steps, validates and shows details', async () => {
    const k = await createTestKit();
    const run = async (sub: string, v = {}) => (await handleCommand('projets', OWNER_ID, fakeOptions(sub, v), k)).content;
    const created = await run('creer', { titre: 'Robot', priorite: 'high', echeance: '2027-06-30' });
    const id = /`(\w{8})`/.exec(created)![1]!;
    await run('etape', { id, titre: 'Moteurs' });
    await run('etape', { id, titre: 'Capteurs' });
    expect(await run('valider', { id, numero: 1 })).toBe('✅ Étape terminée : Moteurs');
    expect(await run('note', { id, texte: 'Commander un Arduino' })).toBe('Note ajoutée.');
    const details = await run('voir', { id });
    expect(details).toContain('▰▰▰▰▰▱▱▱▱▱ 50%');
    expect(details).toContain('✅ 1. Moteurs');
    expect(details).toContain('• Commander un Arduino');
    expect(await run('statut', { id, statut: 'paused' })).toBe('**Robot** : en pause.');
    expect(await run('liste')).toContain('⏸️');
    expect(await run('valider', { id, numero: 5 })).toMatch(/introuvable/);
  });
});
