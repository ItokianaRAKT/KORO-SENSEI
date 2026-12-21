import { createProviders } from '../ai/provider/index.js';
import { systemClock } from '../core/clock.js';
import { loadConfig, requireKeys } from '../core/config.js';
import { createLogger } from '../core/logger.js';
import { openDatabase } from '../db/client.js';
import { startDiscord } from '../interfaces/discord/client.js';
import { createSearchProvider } from '../research/index.js';
import { createServices } from './container.js';

const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL);
requireKeys(config, ['DISCORD_TOKEN', 'DISCORD_OWNER_ID', 'GEMINI_API_KEY'], 'Kuro-sensei');

const db = openDatabase(config.DATABASE_PATH);
const { llm, embedder } = createProviders(config);
if (!llm) throw new Error('GEMINI_API_KEY is required');
const search = createSearchProvider(config);
if (!search) logger.warn('Web search disabled: set SEARCH_PROVIDER=tavily and TAVILY_API_KEY to enable research and watch topics');
const services = createServices({ config, db, clock: systemClock, logger, llm, embedder, search });
services.personality.get(); // logs a clear warning at startup when personality.txt is missing

const discord = await startDiscord(services, config.DISCORD_TOKEN as string, config.DISCORD_OWNER_ID as string);
services.notifications.attach(discord.notifier);
services.notifications.recoverInterrupted();
services.scheduler.start(); // after every job handler is registered
void services.notifications.flush();

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, 'Shutting down');
  await services.scheduler.stop(); // waits for the job in progress
  await services.orchestrator.idle(); // background memory extraction
  await discord.stop();
  db.$client.close();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
logger.info({ timezone: config.TIMEZONE, model: config.GEMINI_MODEL }, 'Kuro-sensei started');
