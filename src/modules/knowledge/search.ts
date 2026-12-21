/** Accent folding shared with the `search` column (drizzle/0001_knowledge_search.sql). */
export const ACCENTS = 'àáâãäåāăąçćčďèéêëēĕėęěìíîïīĭįıñńňòóôõöøōŏőœùúûüūŭůűųýÿźżž';
export const PLAIN = 'aaaaaaaaacccdeeeeeeeeeiiiiiiiinnnoooooooooouuuuuuuuuyyzzz';

const fold = new Map([...ACCENTS].map((c, i) => [c, PLAIN[i] as string]));

export const foldText = (text: string): string => [...text.toLowerCase()].map((c) => fold.get(c) ?? c).join('');

/** Postgres tsquery from free text: each word (2+ chars) as a prefix term, OR-combined (ts_rank orders). */
export function searchQuery(text: string): string | undefined {
  const words = foldText(text).match(/[\p{L}\p{N}]{2,}/gu) ?? [];
  return words.length ? [...new Set(words)].map((w) => `${w}:*`).join(' | ') : undefined;
}
