import { lt } from 'drizzle-orm';
import type { Clock } from '../../core/clock.js';
import type { Db } from '../../db/client.js';
import { processedEvents } from './schema.js';

const RETENTION_MS = 7 * 24 * 3_600_000;

/**
 * Exactly-one-handler guard for incoming events: during a redeploy two processes can be connected to the
 * Discord Gateway at once and both receive the same message; only the one that claims it answers.
 */
export class Inbox {
  private lastPrune = 0;

  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
  ) {}

  /** True for the first caller only. */
  async claim(key: string): Promise<boolean> {
    const now = this.clock.now();
    if (now.getTime() - this.lastPrune > 24 * 3_600_000) {
      this.lastPrune = now.getTime();
      await this.db.delete(processedEvents).where(lt(processedEvents.at, new Date(now.getTime() - RETENTION_MS).toISOString()));
    }
    const rows = await this.db.insert(processedEvents).values({ key, at: now.toISOString() }).onConflictDoNothing().returning({ key: processedEvents.key });
    return rows.length > 0;
  }
}
