import type { Config } from '../core/config.js';
import { TavilySearch } from './tavily.js';
import type { SearchProvider } from './types.js';

export function createSearchProvider(config: Config): SearchProvider | undefined {
  if (config.SEARCH_PROVIDER === 'tavily' && config.TAVILY_API_KEY) return new TavilySearch(config.TAVILY_API_KEY);
  return undefined;
}
