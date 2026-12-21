import { describe, expect, it } from 'vitest';
import { fakeOptions } from '../../../testing/commands.js';
import { createTestKit, OWNER_ID } from '../../../testing/kit.js';
import { handleCommand } from '../handlers.js';

describe('/memoire', () => {
  it('adds, lists, searches, toggles auto and forgets', async () => {
    const k = await createTestKit();
    const run = async (sub: string, v = {}) => (await handleCommand('memoire', OWNER_ID, fakeOptions(sub, v), k)).content;
    expect(await run('ajouter', { texte: 'Il aime le thé vert.', type: 'preference', importance: 4 })).toMatch(/^Retenu : `\w{8}` ★★★★ · Préférence · Il aime le thé vert\./);
    expect(await run('ajouter', { texte: 'il aime le thé vert' })).toMatch(/^Déjà connu/);
    expect(await run('liste', { type: 'preference' })).toContain('thé vert');
    expect(await run('chercher', { requete: 'thé' })).toContain('thé vert');
    expect(await run('auto', { actif: false })).toMatch(/désactivée/);
    expect(await run('liste')).toContain('mémorisation automatique désactivée');
    const id = (await k.memory.list())[0]!.id.slice(0, 8);
    expect(await run('oublier', { id })).toMatch(/^Oublié/);
    expect(await run('liste')).toMatch(/^Aucun souvenir/);
  });
});
