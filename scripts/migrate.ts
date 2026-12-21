import { loadConfig } from '../src/core/config.js';
import { openDatabase } from '../src/db/client.js';

const config = loadConfig();
const database = await openDatabase(config.DATABASE_URL);
await database.close();
console.log(`Migrations applied (${database.driver})`);
