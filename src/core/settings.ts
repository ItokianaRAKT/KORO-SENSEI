import { eq } from 'drizzle-orm';
import { type Db, first } from '../db/client.js';
import { settings } from '../db/core-schema.js';
import type { Clock } from './clock.js';

export class SettingsService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
  ) {}

  async get<T>(key: string, fallback: T): Promise<T> {
    const row = await this.db.select().from(settings).where(eq(settings.key, key)).then(first);
    return row ? (row.value as T) : fallback;
  }

  async delete(key: string): Promise<void> {
    await this.db.delete(settings).where(eq(settings.key, key));
  }

  async set(key: string, value: unknown): Promise<void> {
    const updatedAt = this.clock.now().toISOString();
    await this.db
      .insert(settings)
      .values({ key, value, updatedAt })
      .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt } });
  }
}
