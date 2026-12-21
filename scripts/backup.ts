import { loadConfig } from '../src/core/config.js';
import { backupDatabase } from '../src/db/backup.js';

const config = loadConfig();
const file = await backupDatabase(config.DATABASE_URL, config.BACKUP_DIR, new Date());
console.log(`Backup written: ${file}`);
