import { loadConfig } from '../src/core/config.js';
import { openDatabase } from '../src/db/client.js';

const config = loadConfig();
openDatabase(config.DATABASE_PATH).$client.close();
console.log(`Migrations applied to ${config.DATABASE_PATH}`);
