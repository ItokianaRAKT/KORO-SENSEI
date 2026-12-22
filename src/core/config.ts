import { existsSync } from 'node:fs';
import { IANAZone } from 'luxon';
import { z } from 'zod';

const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : undefined));

const configSchema = z.object({
  DISCORD_TOKEN: optional,
  DISCORD_APP_ID: optional,
  DISCORD_OWNER_ID: optional,
  GEMINI_API_KEY: optional,
  GEMINI_MODEL: z.string().default('gemini-2.5-flash'),
  AI_DAILY_TOKEN_BUDGET: z.coerce.number().int().min(0).default(2_000_000),
  EMBEDDINGS_PROVIDER: z.enum(['gemini', 'none']).default('gemini'),
  EMBEDDINGS_MODEL: z.string().default('gemini-embedding-001'),
  SEARCH_PROVIDER: z.enum(['tavily', 'none']).default('tavily'),
  TAVILY_API_KEY: optional,
  TIMEZONE: z
    .string()
    .default('Indian/Antananarivo')
    .refine((tz) => IANAZone.isValidZone(tz), 'TIMEZONE must be a valid IANA zone (Madagascar: Indian/Antananarivo; "Africa/Antananarivo" does not exist)'),
  /** postgres://… in production; pglite:<dir> or pglite:memory for local development only. */
  DATABASE_URL: z.string().default('pglite:./data/pglite'),
  BACKUP_DIR: z.string().default('./backups'),
  PERSONALITY_PATH: z.string().default('./personality.txt'),
  /** Alternative to the file for hosts without persistent files: the owner's personality text itself. */
  PERSONALITY_TEXT: optional,
  /** Facts about the owner (name, studies, constraints…), sent to the AI alongside the personality. */
  OWNER_PROFILE: optional,
  /** When set, serves GET /healthz on this port (hosts that require an HTTP listener). */
  PORT: optional.pipe(z.coerce.number<string>().int().min(1).max(65535).optional()),
  /** Secrets at rest (integration tokens): 32 bytes, base64 (openssl rand -base64 32). */
  ENCRYPTION_KEY: optional,
  /** Former key, still accepted for decryption during a rotation. */
  ENCRYPTION_KEY_PREVIOUS: optional,
  /** Google OAuth client (Calendar, Tasks). */
  GOOGLE_CLIENT_ID: optional,
  GOOGLE_CLIENT_SECRET: optional,
  /** Must match a redirect URI of the OAuth client. Default: loopback, the owner pastes the resulting address. */
  GOOGLE_REDIRECT_URI: z.string().url().default('http://127.0.0.1:53682/'),
  /** Notion internal integration token (optional): Koro only sees pages shared with that integration. */
  NOTION_TOKEN: optional,
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type Config = z.infer<typeof configSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env, envFile = '.env'): Config {
  if (env === process.env && existsSync(envFile)) process.loadEnvFile(envFile);
  const parsed = configSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid configuration: ${issues}`);
  }
  return parsed.data;
}

/** Throws a readable error listing missing variables needed by a feature. */
export function requireKeys<K extends keyof Config>(config: Config, keys: K[], feature: string): void {
  const missing = keys.filter((k) => config[k] === undefined);
  if (missing.length > 0) throw new Error(`${feature} requires: ${missing.join(', ')} (see .env.example)`);
}
