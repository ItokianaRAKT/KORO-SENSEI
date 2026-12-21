import { describe, expect, it } from 'vitest';
import { commands } from '../../src/interfaces/discord/commands/index.js';

/** Discord rejects the whole registration if one command breaks its limits: check them all before deploying. */
describe('slash commands respect Discord limits', () => {
  const json = commands.map((c) => c.data.toJSON());

  it('names are unique, lowercase and short; descriptions fit', () => {
    expect(new Set(json.map((c) => c.name)).size).toBe(json.length);
    expect(json.length).toBeLessThanOrEqual(100);
    const walk = (opts: { name: string; description: string; options?: unknown[]; choices?: { name: string; value: unknown }[] }[] = [], path: string): string[] =>
      opts.flatMap((o) => {
        const problems: string[] = [];
        if (!/^[-_\p{Ll}\p{N}]{1,32}$/u.test(o.name)) problems.push(`${path}/${o.name}: name`);
        if (o.description.length < 1 || o.description.length > 100) problems.push(`${path}/${o.name}: description ${o.description.length}`);
        if ((o.options?.length ?? 0) > 25) problems.push(`${path}/${o.name}: ${o.options?.length} options`);
        for (const ch of o.choices ?? []) if (ch.name.length > 100) problems.push(`${path}/${o.name}: choice ${ch.name}`);
        return [...problems, ...walk(o.options as never, `${path}/${o.name}`)];
      });
    expect(walk(json as never, '')).toEqual([]);
    const size = (c: unknown) => JSON.stringify(c).length;
    expect(json.filter((c) => size(c) > 8000).map((c) => c.name)).toEqual([]);
  });
});
