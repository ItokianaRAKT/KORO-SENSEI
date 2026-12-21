import { z } from 'zod';
import type { SearchProvider, SearchResult } from './types.js';

const responseSchema = z.object({
  results: z.array(
    z.object({ title: z.string().default(''), url: z.string(), content: z.string().default(''), published_date: z.string().nullish() }),
  ),
});

/** Tavily search API (https://docs.tavily.com). 1 credit per basic search. */
export class TavilySearch implements SearchProvider {
  readonly name = 'tavily';
  constructor(
    private readonly apiKey: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async search(query: string, options: { maxResults?: number; days?: number } = {}): Promise<SearchResult[]> {
    const res = await this.fetchFn('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({
        query,
        max_results: options.maxResults ?? 5,
        search_depth: 'basic',
        ...(options.days ? { topic: 'news', days: options.days } : {}),
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`Tavily ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = responseSchema.parse(await res.json());
    return data.results
      .filter((r) => /^https?:\/\//.test(r.url))
      .map((r) => ({ title: r.title, url: r.url, content: r.content.slice(0, 4000), publishedAt: r.published_date ?? undefined }));
  }
}
