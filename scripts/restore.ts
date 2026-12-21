import { loadConfig } from '../src/core/config.js';
import { restoreDatabase } from '../src/db/backup.js';

const file = process.argv[2];
if (!file) {
  console.error('Usage: pnpm restore <backup-file>   (stop the bot first)');
  process.exit(1);
}
const config = loadConfig();
const { previous } = restoreDatabase(file, config.DATABASE_PATH, new Date());
console.log(`Restored ${file} -> ${config.DATABASE_PATH}`);
if (previous) console.log(`Previous database kept at ${previous}`);
