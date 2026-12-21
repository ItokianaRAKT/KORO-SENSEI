import { openDatabase, type Db } from '../db/client.js';

export const createTestDb = (): Db => openDatabase(':memory:');
