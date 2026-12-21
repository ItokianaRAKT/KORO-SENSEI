import { IntegrationError } from '../../integrations/errors.js';
import type { NotionParent, NotionPort } from './port.js';

/** Notion is optional: every call fails with a clear message when no token is configured. */
export class NotionService {
  constructor(private readonly port?: NotionPort) {}

  configured(): boolean {
    return this.port !== undefined;
  }

  private get api(): NotionPort {
    if (!this.port) throw new IntegrationError('Notion', 'not_configured', 'NOTION_TOKEN absent');
    return this.port;
  }

  async search(query: string, kind?: 'page' | 'data_source', limit?: number) {
    return this.api.search(query.trim(), kind, limit);
  }
  async page(id: string) {
    return this.api.page(cleanId(id));
  }
  async dataSource(id: string) {
    return this.api.dataSource(cleanId(id));
  }
  async query(dataSourceId: string, where?: Record<string, string>, limit?: number) {
    return this.api.query(cleanId(dataSourceId), where, limit);
  }
  async create(parent: NotionParent, input: { title: string; properties?: Record<string, string>; text?: string }) {
    if (!input.title.trim()) throw new IntegrationError('Notion', 'invalid', 'titre requis');
    const p = 'pageId' in parent ? { pageId: cleanId(parent.pageId) } : { dataSourceId: cleanId(parent.dataSourceId) };
    return this.api.create(p, { ...input, title: input.title.trim() });
  }
  async update(id: string, input: { properties?: Record<string, string>; appendText?: string }) {
    return this.api.update(cleanId(id), input);
  }
}

/** Accepts a raw id or a Notion URL (the id is its last 32 hex characters). */
export function cleanId(input: string): string {
  const s = input.trim();
  const m = /([0-9a-f]{32})(?:[?#].*)?$/i.exec(s.replace(/-/g, ''));
  return m ? (m[1] as string).toLowerCase().replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5') : s;
}
