import { describe, expect, it } from 'vitest';
import { fakeOptions } from '../../../testing/commands.js';
import { createTestKit, OWNER_ID } from '../../../testing/kit.js';
import { handleCommand } from '../handlers.js';

describe('/decisions', () => {
  it('analyses, records a choice and a review', async () => {
    const k = await createTestKit();
    const run = async (sub: string, v = {}) => (await handleCommand('decisions', OWNER_ID, fakeOptions(sub, v), k)).content;
    k.ai.push(JSON.stringify({ options: [{ name: 'Vélo', pros: ['Sport'], cons: [], risks: [], score: 7 }, { name: 'Bus', pros: [], cons: ['Lent'], risks: [], score: 5 }], recommendation: 'Vélo', reasoning: 'Bon pour la santé.' }));
    const out = await run('analyser', { question: 'Vélo ou bus ?', options: 'Vélo | Bus' });
    expect(out).toContain('**Recommandation** : Vélo');
    const id = /`(\w{8})`/.exec(out)![1]!;
    expect(await run('choisir', { id, choix: 'Vélo', bilan: '2027-01-31' })).toBe('✅ Choix enregistré : Vélo · rappel de bilan le dim. 31 janv. 2027');
    expect(await run('liste')).toContain('→ Vélo');
    expect(await run('bilan', { id, resultat: 'En forme' })).toBe('📝 Bilan enregistré pour « Vélo ou bus ? ».');
    expect(await run('voir', { id })).toContain('📝 Résultat : En forme');
  });
});
