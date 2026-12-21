import { describe, expect, it } from 'vitest';
import { FakeFetch } from '../../testing/http.js';
import { HttpClient } from '../http.js';
import { NotionApi, NOTION_VERSION } from './api.js';

const rt = (s: string) => [{ plain_text: s }];
const source = {
  id: 'ds1',
  object: 'data_source',
  title: rt('Lectures'),
  properties: {
    Nom: { type: 'title' },
    Auteur: { type: 'rich_text' },
    Pages: { type: 'number' },
    Statut: { type: 'select', select: { options: [{ name: 'À lire' }, { name: 'Lu' }] } },
    Tags: { type: 'multi_select', multi_select: { options: [] } },
    Fini: { type: 'checkbox' },
    Formule: { type: 'formula' },
  },
};

function api() {
  const f = new FakeFetch();
  return { f, notion: new NotionApi(new HttpClient('Notion', { fetch: f.fetch, sleep: async () => undefined }), 'secret-token') };
}

describe('NotionApi', () => {
  it('searches with the integration token and the 2025-09-03 version', async () => {
    const { f, notion } = api();
    f.push({ json: { results: [{ id: 'p1', object: 'page', url: 'https://notion.so/p1', properties: { Name: { type: 'title', title: rt('Idées') } } }, source] } });
    expect(await notion.search('idées', 'page', 5)).toEqual([
      { id: 'p1', kind: 'page', title: 'Idées', url: 'https://notion.so/p1', lastEditedAt: undefined },
      { id: 'ds1', kind: 'data_source', title: 'Lectures', url: undefined, lastEditedAt: undefined },
    ]);
    expect(f.requests[0]!.headers).toMatchObject({ authorization: 'Bearer secret-token', 'notion-version': NOTION_VERSION });
    expect(JSON.parse(f.requests[0]!.body!)).toMatchObject({ query: 'idées', page_size: 5, filter: { property: 'object', value: 'page' } });
  });

  it('reads a page: flattened properties and text of every block page', async () => {
    const { f, notion } = api();
    f.push(
      { json: { id: 'p1', object: 'page', properties: { Nom: { type: 'title', title: rt('Plan') }, Statut: { type: 'select', select: { name: 'Lu' } }, Tags: { type: 'multi_select', multi_select: [{ name: 'a' }, { name: 'b' }] }, Fini: { type: 'checkbox', checkbox: true }, Formule: { type: 'formula', formula: {} } } } },
      { json: { results: [{ type: 'heading_1', heading_1: { rich_text: rt('Titre') } }, { type: 'to_do', to_do: { rich_text: rt('Faire'), checked: true } }], has_more: true, next_cursor: 'c2' } },
      { json: { results: [{ type: 'paragraph', paragraph: { rich_text: rt('Fin') } }, { type: 'image', image: {} }], has_more: false } },
    );
    expect(await notion.page('p1')).toEqual({ id: 'p1', title: 'Plan', url: undefined, properties: { Nom: 'Plan', Statut: 'Lu', Tags: 'a, b', Fini: 'true' }, text: '# Titre\n[x] Faire\nFin', truncated: false });
    expect(new URL(f.requests[2]!.url).searchParams.get('start_cursor')).toBe('c2');
  });

  it('creates an entry in a data source, converting values by property type', async () => {
    const { f, notion } = api();
    f.push({ json: source }, { json: { id: 'new', object: 'page', url: 'https://notion.so/new', properties: {} } });
    await notion.create({ dataSourceId: 'ds1' }, { title: 'Dune', properties: { Auteur: 'Herbert', Pages: '412', Statut: 'À lire', Tags: 'sf, classique', Fini: 'false' }, text: 'Un.\n\nDeux.' });
    const body = JSON.parse(f.requests[1]!.body!);
    expect(body.parent).toEqual({ type: 'data_source_id', data_source_id: 'ds1' });
    expect(body.properties).toEqual({
      Nom: { title: [{ type: 'text', text: { content: 'Dune' } }] },
      Auteur: { rich_text: [{ type: 'text', text: { content: 'Herbert' } }] },
      Pages: { number: 412 },
      Statut: { select: { name: 'À lire' } },
      Tags: { multi_select: [{ name: 'sf' }, { name: 'classique' }] },
      Fini: { checkbox: false },
    });
    expect(body.children).toHaveLength(2);
  });

  it('rejects unknown or read-only properties and invalid numbers before writing', async () => {
    const { f, notion } = api();
    f.push({ json: source }, { json: source }, { json: source });
    await expect(notion.create({ dataSourceId: 'ds1' }, { title: 'x', properties: { Inconnu: 'y' } })).rejects.toThrow(/propriété inconnue : Inconnu/);
    await expect(notion.create({ dataSourceId: 'ds1' }, { title: 'x', properties: { Formule: 'y' } })).rejects.toThrow(/non modifiable/);
    await expect(notion.create({ dataSourceId: 'ds1' }, { title: 'x', properties: { Pages: 'beaucoup' } })).rejects.toThrow(/nombre attendu/);
    expect(f.requests.every((r) => r.method === 'GET')).toBe(true);
  });

  it('queries with typed equality filters and updates properties then appends text', async () => {
    const { f, notion } = api();
    const entry = { id: 'e1', object: 'page', properties: { Nom: { type: 'title', title: rt('Dune') }, Fini: { type: 'checkbox', checkbox: false } } };
    f.push({ json: source }, { json: { results: [entry] } }, { json: entry }, { json: entry }, { json: {} });
    expect(await notion.query('ds1', { Statut: 'Lu', Fini: 'true' })).toEqual([{ id: 'e1', url: undefined, properties: { Nom: 'Dune', Fini: 'false' } }]);
    expect(JSON.parse(f.requests[1]!.body!).filter).toEqual({ and: [{ property: 'Statut', select: { equals: 'Lu' } }, { property: 'Fini', checkbox: { equals: true } }] });
    await notion.update('e1', { properties: { Fini: 'true' }, appendText: 'Terminé.' });
    expect(JSON.parse(f.requests[3]!.body!)).toEqual({ properties: { Fini: { checkbox: true } } });
    expect(f.requests[4]!.url).toBe('https://api.notion.com/v1/blocks/e1/children');
  });

  it('a page not shared with the integration is a clear, normalised error', async () => {
    const { f, notion } = api();
    f.push({ status: 404, json: { object: 'error', code: 'object_not_found', message: 'Could not find page' } });
    await expect(notion.page('p9')).rejects.toThrow('Notion : élément introuvable (object_not_found)');
  });
});
