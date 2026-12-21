import { describe, expect, it } from 'vitest';
import { fakeOptions } from '../../../testing/commands.js';
import { createTestKit, OWNER_ID } from '../../../testing/kit.js';
import { handleCommand } from '../handlers.js';

describe('/veille', () => {
  it('adds, runs now, lists and deletes', async () => {
    const k = await createTestKit();
    const run = async (sub: string, v = {}) => (await handleCommand('veille', OWNER_ID, fakeOptions(sub, v), k)).content;
    const added = await run('ajouter', { sujet: 'IA open source', frequence: 'weekly', heure: 8 });
    expect(added).toMatch(/« IA open source », chaque lundi à 8h/);
    const id = /`(\w{8})`/.exec(added)![1]!;
    k.fakeSearch.push([{ title: 'A', url: 'https://a.dev', content: 'x' }]);
    k.ai.push('Une sortie [1].');
    expect(await run('lancer', { id })).toBe('1 nouveauté(s) : le résumé arrive en notification.');
    expect(await run('lancer', { id })).toBe('Rien de nouveau.');
    expect(await run('liste')).toMatch(/📡 `\w{8}` IA open source · hebdo 8h · dernière/);
    expect(await run('supprimer', { id })).toBe('🗑️ Veille supprimée : IA open source');
  });
});
