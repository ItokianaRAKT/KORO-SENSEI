import type { SearchProvider, SearchResult } from '../research/types.js';

/** Returns queued result sets in order (empty when none left) and records queries. */
export class FakeSearch implements SearchProvider {
  readonly name = 'fake';
  readonly queries: string[] = [];
  private readonly queue: SearchResult[][] = [];

  push(...sets: SearchResult[][]): this {
    this.queue.push(...sets);
    return this;
  }

  async search(query: string): Promise<SearchResult[]> {
    this.queries.push(query);
    return this.queue.shift() ?? [];
  }
}
