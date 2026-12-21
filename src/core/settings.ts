import { eq } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { settings } from '../db/core-schema.js';
import type { Clock } from './clock.js';

export class SettingsService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
  ) {}

  get<T>(key: string, fallback: T): T {
    const row = this.db.select().from(settings).where(eq(settings.key, key)).get();
    return row ? (row.value as T) : fallback;
  }

  delete(key: string): void {
    this.db.delete(settings).where(eq(settings.key, key)).run();
  }

  set(key: string, value: unknown): void {
    const updatedAt = this.clock.now().toISOString();
    this.db
      .insert(settings)
      .values({ key, value, updatedAt })
      .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt } })
      .run();
  }
}
