/** Owner's Notion workspace, limited to what was explicitly shared with the integration. All text is untrusted. */
export interface NotionRef {
  id: string;
  kind: 'page' | 'data_source';
  title: string;
  url?: string;
  lastEditedAt?: string;
}

export interface NotionPage {
  id: string;
  title: string;
  url?: string;
  /** Property values flattened to text. */
  properties: Record<string, string>;
  /** Page content as plain text (top-level blocks). */
  text: string;
  truncated: boolean;
}

export interface NotionProperty {
  name: string;
  type: string;
  options?: string[];
}

export interface NotionDataSource {
  id: string;
  title: string;
  properties: NotionProperty[];
}

export interface NotionEntry {
  id: string;
  url?: string;
  properties: Record<string, string>;
}

export type NotionParent = { pageId: string } | { dataSourceId: string };

export interface NotionPort {
  search(query: string, kind?: NotionRef['kind'], limit?: number): Promise<NotionRef[]>;
  page(id: string): Promise<NotionPage>;
  dataSource(id: string): Promise<NotionDataSource>;
  /** Entries of a data source, optionally where each given property equals the given text value. */
  query(dataSourceId: string, where?: Record<string, string>, limit?: number): Promise<NotionEntry[]>;
  create(parent: NotionParent, input: { title: string; properties?: Record<string, string>; text?: string }): Promise<NotionRef>;
  update(id: string, input: { properties?: Record<string, string>; appendText?: string }): Promise<NotionRef>;
}
