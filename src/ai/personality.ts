import { readFileSync } from 'node:fs';
import type { Logger } from '../core/logger.js';

export const MISSING_PERSONALITY_WARNING =
  'personality.txt est absent : Kuro-sensei fonctionne avec un comportement neutre. ' +
  'Fournis ce fichier ou la variable PERSONALITY_TEXT (voir docs/setup.md) pour obtenir la personnalité attendue.';

/**
 * The owner-written personality, read-only for Kuro. Source: PERSONALITY_TEXT when set (hosts without
 * persistent files), otherwise the file, re-read on each use so edits apply without restart.
 */
export class PersonalitySource {
  private warned = false;
  constructor(
    private readonly path: string,
    private readonly logger: Logger,
    private readonly inline?: string,
  ) {}

  get(): string | undefined {
    if (this.inline?.trim()) return this.inline.trim();
    let text: string;
    try {
      text = readFileSync(this.path, 'utf8').trim();
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      text = '';
    }
    if (text) {
      this.warned = false;
      return text;
    }
    if (!this.warned) this.logger.warn({ path: this.path }, MISSING_PERSONALITY_WARNING);
    this.warned = true;
    return undefined;
  }

  isPresent(): boolean {
    return this.get() !== undefined;
  }
}
