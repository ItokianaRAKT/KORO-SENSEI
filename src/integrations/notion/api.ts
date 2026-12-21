import type { NotionDataSource, NotionEntry, NotionPage, NotionParent, NotionPort, NotionProperty, NotionRef } from '../../modules/notion/port.js';
import { IntegrationError } from '../errors.js';
import { collectPages, type HttpClient, type HttpRequest } from '../http.js';

const BASE = 'https://api.notion.com/v1';
export const NOTION_VERSION = '2025-09-03';
const MAX_TEXT = 12_000;
const MAX_BLOCK_PAGES = 5;

type RichText = { plain_text?: string }[];
type Prop = { type: string; [k: string]: unknown };
interface Page {
  id: string;
  object: 'page';
  url?: string;
  last_edited_time?: string;
  properties: Record<string, Prop>;
}
interface DataSource {
  id: string;
  object: 'data_source';
  url?: string;
  last_edited_time?: string;
  title?: RichText;
  properties: Record<string, { type: string; select?: { options: { name: string }[] }; multi_select?: { options: { name: string }[] }; status?: { options: { name: string }[] } }>;
}
interface Block {
  type: string;
  [k: string]: unknown;
}

const plain = (rt?: RichText) => (rt ?? []).map((t) => t.plain_text ?? '').join('');

/** Notion REST API (version 2025-09-03: databases expose data sources) with an internal integration token. */
export class NotionApi implements NotionPort {
  constructor(
    private readonly http: HttpClient,
    private readonly token: string,
  ) {}

  async search(query: string, kind?: NotionRef['kind'], limit = 10): Promise<NotionRef[]> {
    const r = await this.call<{ results: (Page | DataSource)[] }>({
      method: 'POST',
      url: `${BASE}/search`,
      body: { query, page_size: Math.min(limit, 50), ...(kind ? { filter: { property: 'object', value: kind } } : {}), sort: { direction: 'descending', timestamp: 'last_edited_time' } },
    });
    return r.results.map((x) => ({ id: x.id, kind: x.object, title: x.object === 'page' ? pageTitle(x) : plain(x.title), url: x.url, lastEditedAt: x.last_edited_time }));
  }

  async page(id: string): Promise<NotionPage> {
    const p = await this.call<Page>({ url: `${BASE}/pages/${encodeURIComponent(id)}` });
    let pages = 0;
    const blocks = await collectPages(async (cursor) => {
      pages++;
      const r = await this.call<{ results: Block[]; next_cursor?: string | null; has_more?: boolean }>({ url: `${BASE}/blocks/${encodeURIComponent(id)}/children`, query: { page_size: 100, start_cursor: cursor } });
      return { items: r.results, next: r.has_more ? (r.next_cursor ?? undefined) : undefined };
    }, MAX_BLOCK_PAGES);
    const full = blocks.map(blockText).filter(Boolean).join('\n');
    return {
      id: p.id,
      title: pageTitle(p),
      url: p.url,
      properties: flatten(p.properties),
      text: full.slice(0, MAX_TEXT),
      truncated: full.length > MAX_TEXT || pages >= MAX_BLOCK_PAGES,
    };
  }

  async dataSource(id: string): Promise<NotionDataSource> {
    const d = await this.call<DataSource>({ url: `${BASE}/data_sources/${encodeURIComponent(id)}` });
    return { id: d.id, title: plain(d.title), properties: schema(d) };
  }

  async query(dataSourceId: string, where: Record<string, string> = {}, limit = 25): Promise<NotionEntry[]> {
    const conds = Object.keys(where).length ? await this.filters(dataSourceId, where) : [];
    const r = await this.call<{ results: Page[] }>({
      method: 'POST',
      url: `${BASE}/data_sources/${encodeURIComponent(dataSourceId)}/query`,
      body: { page_size: Math.min(limit, 100), ...(conds.length ? { filter: conds.length === 1 ? conds[0] : { and: conds } } : {}) },
    });
    return r.results.map((p) => ({ id: p.id, url: p.url, properties: flatten(p.properties) }));
  }

  async create(parent: NotionParent, input: { title: string; properties?: Record<string, string>; text?: string }): Promise<NotionRef> {
    let properties: Record<string, unknown>;
    if ('dataSourceId' in parent) {
      const props = schema(await this.call<DataSource>({ url: `${BASE}/data_sources/${encodeURIComponent(parent.dataSourceId)}` }));
      const titleProp = props.find((p) => p.type === 'title');
      if (!titleProp) throw new IntegrationError('Notion', 'invalid', 'source sans propriété titre');
      properties = { ...toValues(props, input.properties ?? {}), [titleProp.name]: { title: richText(input.title) } };
    } else {
      if (input.properties && Object.keys(input.properties).length) throw new IntegrationError('Notion', 'invalid', 'une sous-page n’a pas d’autres propriétés que son titre');
      properties = { title: { title: richText(input.title) } };
    }
    const p = await this.call<Page>({
      method: 'POST',
      url: `${BASE}/pages`,
      body: { parent: 'dataSourceId' in parent ? { type: 'data_source_id', data_source_id: parent.dataSourceId } : { type: 'page_id', page_id: parent.pageId }, properties, ...(input.text ? { children: paragraphs(input.text) } : {}) },
    });
    return { id: p.id, kind: 'page', title: input.title, url: p.url };
  }

  async update(id: string, input: { properties?: Record<string, string>; appendText?: string }): Promise<NotionRef> {
    let p = await this.call<Page>({ url: `${BASE}/pages/${encodeURIComponent(id)}` });
    if (input.properties && Object.keys(input.properties).length) {
      const props = Object.entries(p.properties).map(([name, v]) => ({ name, type: v.type }));
      p = await this.call<Page>({ method: 'PATCH', url: `${BASE}/pages/${encodeURIComponent(id)}`, body: { properties: toValues(props, input.properties) } });
    }
    if (input.appendText) await this.call({ method: 'PATCH', url: `${BASE}/blocks/${encodeURIComponent(id)}/children`, body: { children: paragraphs(input.appendText) } });
    return { id: p.id, kind: 'page', title: pageTitle(p), url: p.url };
  }

  private async filters(dataSourceId: string, where: Record<string, string>): Promise<unknown[]> {
    const props = schema(await this.call<DataSource>({ url: `${BASE}/data_sources/${encodeURIComponent(dataSourceId)}` }));
    return Object.entries(where).map(([name, value]) => {
      const p = props.find((x) => x.name === name);
      if (!p) throw new IntegrationError('Notion', 'invalid', `propriété inconnue : ${name}`);
      const cond: Record<string, unknown> =
        p.type === 'checkbox' ? { equals: value === 'true' } : p.type === 'number' ? { equals: Number(value) } : p.type === 'multi_select' ? { contains: value } : { equals: value };
      return { property: name, [p.type]: cond };
    });
  }

  private call<T>(req: HttpRequest): Promise<T> {
    return this.http.request<T>({ ...req, headers: { ...req.headers, authorization: `Bearer ${this.token}`, 'notion-version': NOTION_VERSION } });
  }
}

function pageTitle(p: Page): string {
  const t = Object.values(p.properties).find((v) => v.type === 'title');
  return plain(t?.title as RichText) || '(sans titre)';
}

function schema(d: DataSource): NotionProperty[] {
  return Object.entries(d.properties).map(([name, v]) => {
    const options = (v.select ?? v.multi_select ?? v.status)?.options.map((o) => o.name);
    return { name, type: v.type, ...(options ? { options } : {}) };
  });
}

/** Property values as text; unsupported types are skipped. */
function flatten(props: Record<string, Prop>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, v] of Object.entries(props)) {
    const x = v[v.type] as never;
    const s = (() => {
      switch (v.type) {
        case 'title':
        case 'rich_text':
          return plain(x);
        case 'number':
          return x === null ? '' : String(x);
        case 'select':
        case 'status':
          return (x as { name?: string } | null)?.name ?? '';
        case 'multi_select':
          return ((x as { name: string }[]) ?? []).map((o) => o.name).join(', ');
        case 'date': {
          const d = x as { start: string; end?: string | null } | null;
          return d ? `${d.start}${d.end ? ` → ${d.end}` : ''}` : '';
        }
        case 'checkbox':
          return x ? 'true' : 'false';
        case 'url':
        case 'email':
        case 'phone_number':
          return (x as string | null) ?? '';
        case 'created_time':
        case 'last_edited_time':
          return x as string;
        default:
          return undefined;
      }
    })();
    if (s !== undefined) out[name] = s;
  }
  return out;
}

/** Text values → Notion property values, by declared type. */
function toValues(props: { name: string; type: string; options?: string[] }[], values: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(values)) {
    const p = props.find((x) => x.name === name);
    if (!p) throw new IntegrationError('Notion', 'invalid', `propriété inconnue : ${name}`);
    switch (p.type) {
      case 'title':
        out[name] = { title: richText(value) };
        break;
      case 'rich_text':
        out[name] = { rich_text: richText(value) };
        break;
      case 'number':
        if (!Number.isFinite(Number(value))) throw new IntegrationError('Notion', 'invalid', `${name} : nombre attendu`);
        out[name] = { number: Number(value) };
        break;
      case 'select':
        out[name] = { select: value ? { name: value } : null };
        break;
      case 'status':
        out[name] = { status: { name: value } };
        break;
      case 'multi_select':
        out[name] = { multi_select: value.split(',').map((s) => s.trim()).filter(Boolean).map((n) => ({ name: n })) };
        break;
      case 'date':
        out[name] = { date: value ? { start: value } : null };
        break;
      case 'checkbox':
        out[name] = { checkbox: value === 'true' };
        break;
      case 'url':
      case 'email':
      case 'phone_number':
        out[name] = { [p.type]: value || null };
        break;
      default:
        throw new IntegrationError('Notion', 'invalid', `${name} : type ${p.type} non modifiable par Kuro`);
    }
  }
  return out;
}

const richText = (s: string) => chunks(s, 2000).map((content) => ({ type: 'text', text: { content } }));

function chunks(s: string, n: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < s.length; i += n) out.push(s.slice(i, i + n));
  return out.length ? out : [''];
}

/** Plain text → paragraph blocks (Notion: 2000 characters per text object, 100 blocks per request). */
function paragraphs(text: string): unknown[] {
  const paras = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  if (paras.length > 100) throw new IntegrationError('Notion', 'invalid', 'texte trop long (100 paragraphes maximum)');
  return paras.map((p) => ({ object: 'block', type: 'paragraph', paragraph: { rich_text: richText(p) } }));
}

function blockText(b: Block): string {
  const v = b[b.type] as { rich_text?: RichText; checked?: boolean; title?: string } | undefined;
  const t = plain(v?.rich_text);
  switch (b.type) {
    case 'heading_1':
      return `# ${t}`;
    case 'heading_2':
      return `## ${t}`;
    case 'heading_3':
      return `### ${t}`;
    case 'bulleted_list_item':
    case 'numbered_list_item':
      return `- ${t}`;
    case 'to_do':
      return `[${v?.checked ? 'x' : ' '}] ${t}`;
    case 'quote':
      return `> ${t}`;
    case 'child_page':
    case 'child_database':
      return `(${b.type === 'child_page' ? 'sous-page' : 'base'} : ${v?.title ?? ''})`;
    default:
      return t;
  }
}
