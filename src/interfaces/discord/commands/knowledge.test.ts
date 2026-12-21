import { describe, expect, it } from 'vitest';
import { fakeOptions } from '../../../testing/commands.js';
import { createTestKit, OWNER_ID } from '../../../testing/kit.js';
import { handleCommand } from '../handlers.js';

describe('/connaissances', () => {
  it('adds, searches, shows and deletes', async () => {
    const k = await createTestKit();
    const run = async (sub: string, v = {}) => (await handleCommand('connaissances', OWNER_ID, fakeOptions(sub, v), k)).content;
    expect(await run('ajouter', { titre: 'FTS5', url: 'https://sqlite.org/fts5.html', tags: 'sql, recherche' })).toMatch(/Lien · \*\*FTS5\*\* #recherche #sql/);
    expect(await run('chercher', { requete: 'fts5' })).toContain('FTS5');
    const id = (await k.knowledge.list())[0]!.id.slice(0, 8);
    expect(await run('voir', { id })).toContain('https://sqlite.org/fts5.html');
    expect(await run('tags')).toBe('#recherche (1) · #sql (1)');
    expect(await run('supprimer', { id })).toBe('Supprimé : FTS5');
    expect(await run('liste')).toMatch(/vide/);
  });
});
