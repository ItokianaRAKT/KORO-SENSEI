import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { describe, expect, it } from 'vitest';
import { loadConfig, requireKeys } from './config.js';

describe('loadConfig', () => {
  it('applies defaults without any key', () => {
    const c = loadConfig({});
    expect(c.TIMEZONE).toBe('Indian/Antananarivo');
    expect(c.GEMINI_API_KEY).toBeUndefined();
    expect(c.AI_DAILY_TOKEN_BUDGET).toBe(2_000_000);
  });

  it('treats blank values as missing', () => {
    expect(loadConfig({ DISCORD_TOKEN: '  ' }).DISCORD_TOKEN).toBeUndefined();
  });

  it('rejects an invalid timezone', () => {
    expect(() => loadConfig({ TIMEZONE: 'Mars/Olympus' })).toThrow(/TIMEZONE/);
  });

  it('requireKeys lists missing variables', () => {
    expect(() => requireKeys(loadConfig({}), ['DISCORD_TOKEN', 'GEMINI_API_KEY'], 'Bot')).toThrow(
      'Bot requires: DISCORD_TOKEN, GEMINI_API_KEY',
    );
  });
});

describe('timezone name', () => {
  it('Africa/Antananarivo is not an IANA zone; Indian/Antananarivo is', () => {
    expect(() => loadConfig({ TIMEZONE: 'Africa/Antananarivo' })).toThrow(/Indian\/Antananarivo/);
    expect(loadConfig({ TIMEZONE: 'Indian/Antananarivo' }).TIMEZONE).toBe('Indian/Antananarivo');
  });

  it('accepts .env.example copied as is (empty values mean unset)', () => {
    const env = parseEnv(readFileSync(new URL('../../.env.example', import.meta.url), 'utf8'));
    const c = loadConfig(env as NodeJS.ProcessEnv);
    expect([c.PORT, c.DISCORD_TOKEN, c.TIMEZONE, c.DATABASE_URL]).toEqual([undefined, undefined, 'Indian/Antananarivo', 'pglite:./data/pglite']);
    expect(loadConfig({ PORT: '8080' }).PORT).toBe(8080);
    expect(() => loadConfig({ PORT: '0' })).toThrow(/PORT/);
  });
});
