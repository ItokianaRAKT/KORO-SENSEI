import type { Config } from '../../core/config.js';
import { GeminiEmbedder, GeminiLLM } from './gemini.js';
import type { Embedder, LLM } from './types.js';

/** Real providers from config; undefined when the required key is absent. */
export function createProviders(config: Config): { llm?: LLM; embedder?: Embedder } {
  const key = config.GEMINI_API_KEY;
  return {
    llm: key ? new GeminiLLM(key, config.GEMINI_MODEL) : undefined,
    embedder: key && config.EMBEDDINGS_PROVIDER === 'gemini' ? new GeminiEmbedder(key, config.EMBEDDINGS_MODEL) : undefined,
  };
}
