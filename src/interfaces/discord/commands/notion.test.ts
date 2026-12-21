import { describe, expect, it } from 'vitest';
import { fakeOptions } from '../../../testing/commands.js';
import { createTestKit, OWNER_ID } from '../../../testing/kit.js';
import { handleCommand } from '../handlers.js';

describe('/notion', () => {
  it('searches, reads and writes a sub-page', async () => {
    const k = await createTestKit(undefined, { NOTION_TOKEN: 'tok' });
    const run = async (sub: string, v = {}) => (await handleCommand('notion', OWNER_ID, fakeOptions(sub, v), k)).content;
    const page = { id: 'p1', object: 'page', url: 'https://notion.so/p1', properties: { Nom: { type: 'title', title: [{ plain_text: 'Idées' }] } } };
    k.fakeFetch.push({ json: { results: [] } }, { json: { results: [page] } }, { json: page }, { json: { results: [{ type: 'paragraph', paragraph: { rich_text: [{ plain_text: 'Écrire un roman' }] } }] } }, { json: { ...page, id: 'p2' } });
    expect(await run('chercher', { requete: 'rien' })).toMatch(/Rien trouvé/);
    expect(await run('chercher', { requete: 'idées' })).toBe('📄 Idées `p1`');
    expect(await run('lire', { id: 'p1' })).toBe('📄 **Idées** — <https://notion.so/p1>\n• Nom : Idées\n\nÉcrire un roman');
    expect(await run('noter', { parent: 'p1', titre: 'Chapitre 1', texte: 'Il était une fois.' })).toBe('📝 Page créée : Chapitre 1 — <https://notion.so/p1>');
  });
});
