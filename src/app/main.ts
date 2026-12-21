import { createProviders } from '../ai/provider/index.js';
import { systemClock } from '../core/clock.js';
import { loadConfig, requireKeys } from '../core/config.js';
import { createLogger } from '../core/logger.js';
import { openDatabase } from '../db/client.js';
import { startDiscord } from '../interfaces/discord/client.js';
import { createSearchProvider } from '../research/index.js';
import { createServices } from './container.js';
import { startHealthServer } from './health.js';

const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL);
requireKeys(config, ['DISCORD_TOKEN', 'DISCORD_OWNER_ID', 'GEMINI_API_KEY'], 'Kuro-sensei');

const database = await openDatabase(config.DATABASE_URL);
if (database.driver === 'pglite')
  logger.warn('DATABASE_URL uses PGlite (embedded, local development only). Production requires DATABASE_URL=postgres://…');
const { llm, embedder } = createProviders(config);
if (!llm) throw new Error('GEMINI_API_KEY is required');
const search = createSearchProvider(config);
if (!search) logger.warn('Web search disabled: set SEARCH_PROVIDER=tavily and TAVILY_API_KEY to enable research and watch topics');
const services = await createServices({ config, db: database.db, clock: systemClock, logger, llm, embedder, search });
services.personality.get(); // logs a clear warning at startup when the personality is missing

const discord = await startDiscord(services, config.DISCORD_TOKEN as string, config.DISCORD_OWNER_ID as string);
services.notifications.attach(discord.notifier);
services.scheduler.start(); // after every job handler is registered; takes over jobs abandoned by a crashed process
void services.notifications.flush().catch((err: unknown) => logger.error({ err }, 'Initial flush failed'));
const health = config.PORT ? startHealthServer(config.PORT, () => discord.client.isReady()) : undefined;

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, 'Shutting down');
  health?.close();
  await services.scheduler.stop(); // waits for the job in progress
  await services.orchestrator.idle(); // background memory extraction
  await discord.stop();
  await database.close();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
logger.info({ timezone: config.TIMEZONE, model: config.GEMINI_MODEL, database: database.driver }, 'Kuro-sensei started');
