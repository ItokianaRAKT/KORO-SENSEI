import { loadConfig } from '../src/core/config.js';
import { restoreDatabase } from '../src/db/backup.js';

const file = process.argv[2];
if (!file) {
  console.error('Usage: pnpm restore <backup-file.dump>   (stop the bot first)');
  process.exit(1);
}
const config = loadConfig();
await restoreDatabase(config.DATABASE_URL, file);
console.log(`Restored ${file}`);
