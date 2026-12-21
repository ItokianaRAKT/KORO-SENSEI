import type { Logger } from '../core/logger.js';
import { cosine, fromBlob } from './provider/vectors.js';
import type { Embedder, EmbeddingKind } from './provider/types.js';

/** Embeds one text, or returns undefined when embeddings are disabled or fail (callers fall back to text search). */
export async function tryEmbed(
  embedder: Embedder | undefined,
  text: string,
  kind: EmbeddingKind,
  logger: Logger,
): Promise<Float32Array | undefined> {
  if (!embedder) return undefined;
  try {
    return (await embedder.embed([text], kind))[0];
  } catch (err) {
    logger.warn({ err }, 'Embedding failed; falling back to text search');
    return undefined;
  }
}

/** Ranks rows by cosine similarity; rows embedded with another model are skipped. */
export function rankBySimilarity<T extends { embedding: Uint8Array | null; embeddingModel: string | null }>(
  query: Float32Array,
  model: string,
  rows: T[],
): (T & { score: number })[] {
  return rows
    .filter((r) => r.embedding && r.embeddingModel === model)
    .map((r) => ({ ...r, score: cosine(query, fromBlob(r.embedding as Uint8Array)) }))
    .sort((a, b) => b.score - a.score);
}

/** Accent- and case-insensitive word match score, used when no embeddings exist. */
export function textScore(query: string, text: string): number {
  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const words = norm(query).match(/\p{L}{3,}|\d+/gu) ?? [];
  if (words.length === 0) return 0;
  const t = norm(text);
  return words.filter((w) => t.includes(w)).length / words.length;
}
