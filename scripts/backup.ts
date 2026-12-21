import { loadConfig } from '../src/core/config.js';
import { backupDatabase } from '../src/db/backup.js';
import { openDatabase } from '../src/db/client.js';

const config = loadConfig();
const db = openDatabase(config.DATABASE_PATH, { migrate: false });
const file = await backupDatabase(db, config.BACKUP_DIR, new Date());
db.$client.close();
console.log(`Backup written: ${file}`);
