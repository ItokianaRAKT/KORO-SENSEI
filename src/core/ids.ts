import { randomUUID } from 'node:crypto';
import { NotFoundError, UserError } from './errors.js';

export const newId = (): string => randomUUID();

/** 8-char prefix shown to the owner; any unique prefix is accepted back. */
export const shortId = (id: string): string => id.slice(0, 8);

/** Picks the single row whose id starts with `prefix`. */
export function pickByPrefix<T extends { id: string }>(rows: T[], prefix: string, label: string): T {
  const matches = rows.filter((r) => r.id.startsWith(prefix.trim()));
  if (matches.length === 0 || !prefix.trim()) throw new NotFoundError(label, prefix);
  if (matches.length > 1) throw new UserError(`Identifiant ambigu « ${prefix} » : précise davantage.`);
  return matches[0] as T;
}
