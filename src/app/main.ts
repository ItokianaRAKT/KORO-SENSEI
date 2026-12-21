import { loadConfig } from '../core/config.js';
import { createLogger } from '../core/logger.js';
import { openDatabase } from '../db/client.js';

const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL);
const db = openDatabase(config.DATABASE_PATH);
logger.info({ db: config.DATABASE_PATH, timezone: config.TIMEZONE }, 'Kuro-sensei foundation ready');
db.$client.close();
