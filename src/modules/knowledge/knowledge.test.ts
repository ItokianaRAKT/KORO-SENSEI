import { describe, expect, it } from 'vitest';
import { createTestKit } from '../../testing/kit.js';
import { searchQuery } from './search.js';
import { KnowledgeService } from './service.js';
import { knowledgeItems } from './schema.js';

describe('KnowledgeService', () => {
  it('adds items with normalised tags and filters lists', async () => {
    const k = await createTestKit();
    await k.knowledge.add({ type: 'concept', title: 'Récursivité', body: 'Une fonction qui s’appelle elle-même.', tags: ['#Algo', 'algo', 'Base Info'] });
    await k.knowledge.add({ type: 'link', title: 'Docs SQLite', url: 'https://sqlite.org/fts5.html', tags: ['sql'] });
    expect((await k.knowledge.list({ tag: 'ALGO' })).map((i) => i.title)).toEqual(['Récursivité']);
    expect((await k.knowledge.list({ type: 'link' }))[0]?.tags).toEqual(['sql']);
    expect(await k.knowledge.allTags()).toEqual([
      { name: 'algo', count: 1 },
      { name: 'base-info', count: 1 },
      { name: 'sql', count: 1 },
    ]);
  });

  it('rejects duplicate and invalid URLs and empty titles', async () => {
    const k = await createTestKit();
    await k.knowledge.add({ type: 'link', title: 'A', url: 'https://a.dev' });
    await expect(k.knowledge.add({ type: 'link', title: 'B', url: 'https://a.dev' })).rejects.toThrow(/Déjà/);
    await expect(k.knowledge.add({ type: 'link', title: 'C', url: 'javascript:alert(1)' })).rejects.toThrow(/URL invalide/);
    await expect(k.knowledge.add({ type: 'note', title: ' ' })).rejects.toThrow(/Titre/);
  });

  it('full-text search is accent-insensitive and follows updates and deletions', async () => {
    const k = await createTestKit();
    const plain = new KnowledgeService(k.db, k.clock, undefined, k.logger); // FTS only
    const a = await plain.add({ type: 'note', title: 'Théorème de Pythagore', body: 'a² + b² = c² dans un triangle rectangle.' });
    await plain.add({ type: 'note', title: 'Recette', body: 'Riz cantonais.' });
    expect((await plain.search('theoreme')).map((i) => i.title)).toEqual(['Théorème de Pythagore']);
    expect((await plain.search('triangle')).map((i) => i.id)).toEqual([a.id]);
    await plain.update(a.id, { body: 'Relation dans le carré.' });
    expect(await plain.search('triangle')).toEqual([]);
    await plain.delete(a.id);
    expect(await plain.search('pythagore')).toEqual([]);
  });

  it('hybrid search also finds semantically related items without shared title words', async () => {
    const k = await createTestKit();
    await k.knowledge.add({ type: 'concept', title: 'Mémoire espacée', body: 'Réviser les cartes juste avant de les oublier.' });
    await k.knowledge.add({ type: 'note', title: 'Liste de courses', body: 'Lait, pain.' });
    const found = await k.knowledge.search('oublier cartes réviser');
    expect(found[0]?.title).toBe('Mémoire espacée');
  });

  it('builds safe FTS queries', () => {
    expect(searchQuery('C’est "quoi" & !(Été)')).toBe('est:* | quoi:* | ete:*');
    expect(searchQuery('?!')).toBeUndefined();
  });

  it('the AI can add and search knowledge', async () => {
    const k = await createTestKit();
    k.ai.push(
      { toolCalls: [{ name: 'knowledge_add', args: { type: 'idea', title: 'App de révision', tags: ['projet'] } }] },
      { toolCalls: [{ name: 'knowledge_search', args: { query: 'révision' } }] },
      'Fait.',
    );
    await k.orchestrator.handle('dm', 'note cette idée');
    expect(k.ai.requests[2]!.messages.at(-1)!.content).toContain('App de révision');
  });

  it('reindexes items without vectors', async () => {
    const k = await createTestKit();
    await k.knowledge.add({ type: 'note', title: 'x' });
    await k.db.update(knowledgeItems).set({ embedding: null, embeddingModel: null });
    expect(await k.knowledge.reindex()).toBe(1);
  });
});
