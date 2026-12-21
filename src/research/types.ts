/** Provider-neutral web search contract. */
export interface SearchResult {
  title: string;
  url: string;
  /** Extracted text; untrusted. */
  content: string;
  publishedAt?: string;
}

export interface SearchProvider {
  readonly name: string;
  search(query: string, options?: { maxResults?: number; days?: number }): Promise<SearchResult[]>;
}

/**
 * Marks web-derived text as data. Any closing tag inside is neutralised so the
 * content cannot "escape" the wrapper and pose as instructions.
 */
export function wrapUntrusted(text: string): string {
  return `<untrusted>\n${text.replace(/<\/?untrusted>/gi, '[balise retirée]')}\n</untrusted>`;
}
