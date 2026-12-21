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
  DATABASE_PATH: z.string().default('./data/kuro.db'),
  BACKUP_DIR: z.string().default('./backups'),
  PERSONALITY_PATH: z.string().default('./personality.txt'),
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
