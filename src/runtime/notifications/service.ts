import { createHash } from 'node:crypto';
import { and, asc, desc, eq, lte } from 'drizzle-orm';
import type { Clock } from '../../core/clock.js';
import { errorMessage } from '../../core/errors.js';
import { newId } from '../../core/ids.js';
import type { Logger } from '../../core/logger.js';
import type { SettingsService } from '../../core/settings.js';
import type { Db } from '../../db/client.js';
import type { Notifier, OutgoingMessage } from './notifier.js';
import { notifications } from './schema.js';

export type Notification = typeof notifications.$inferSelect;

export interface EnqueueInput extends OutgoingMessage {
  /** Logical identity of the notification, e.g. `reminder:<id>:<occurrence>`. */
  dedupeKey: string;
  kind: string;
}

const MAX_ATTEMPTS = 6;
const SEND_TIMEOUT_MS = 30_000;
const PAUSE_KEY = 'notifications.paused_until';
const retryDelayMs = (attempt: number) => Math.min(30_000 * 2 ** (attempt - 1), 30 * 60_000);

/** Short stable key for transports with size limits (Discord nonce ≤ 25 chars). */
export const idempotencyKey = (id: string) => createHash('sha256').update(id).digest('hex').slice(0, 20);

/**
 * Transactional outbox.
 * - `dedupe_key` UNIQUE: a logical notification is enqueued at most once.
 * - Delivery state machine: pending → sending → sent | pending (retry) | failed.
 * - A row left `sending` by a crash is retried with the same idempotency key, so the
 *   transport can drop the duplicate (Discord: nonce, only within a few minutes).
 */
export class NotificationService {
  private notifier: Notifier | undefined;
  private flushing: Promise<number> | undefined;

  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly settings: SettingsService,
    private readonly logger: Logger,
    private readonly sendTimeoutMs = SEND_TIMEOUT_MS,
  ) {}

  attach(notifier: Notifier): void {
    this.notifier = notifier;
  }

  /** Returns false when this dedupe key was already enqueued (nothing is sent twice). */
  enqueue(input: EnqueueInput): boolean {
    const now = this.clock.now().toISOString();
    const inserted = this.db
      .insert(notifications)
      .values({
        id: newId(),
        dedupeKey: input.dedupeKey,
        kind: input.kind,
        content: input.content,
        confirmations: input.confirmations,
        status: 'pending',
        nextAttemptAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing({ target: notifications.dedupeKey })
      .run().changes;
    if (inserted === 0) {
      this.logger.debug({ dedupeKey: input.dedupeKey }, 'Notification already enqueued');
      return false;
    }
    void this.flush().catch((err: unknown) => this.logger.error({ err }, 'Flush failed'));
    return true;
  }

  /** Delivers due notifications. Concurrent calls share one pass. Returns the number sent. */
  flush(): Promise<number> {
    this.flushing ??= this.deliverDue().finally(() => (this.flushing = undefined));
    return this.flushing;
  }

  /** On start: rows stuck in `sending` (crash during delivery) go back to `pending`. */
  recoverInterrupted(): number {
    const n = this.db
      .update(notifications)
      .set({ status: 'pending', updatedAt: this.clock.now().toISOString() })
      .where(eq(notifications.status, 'sending'))
      .run().changes;
    if (n > 0) this.logger.warn({ count: n }, 'Notifications interrupted during delivery will be retried (transport-level dedupe)');
    return n;
  }

  pause(until?: Date): void {
    this.settings.set(PAUSE_KEY, (until ?? new Date('9999-12-31T00:00:00Z')).toISOString());
  }

  resume(): void {
    this.settings.delete(PAUSE_KEY);
    void this.flush().catch((err: unknown) => this.logger.error({ err }, 'Flush failed'));
  }

  pausedUntil(): Date | undefined {
    const v = this.settings.get<string | null>(PAUSE_KEY, null);
    return v && new Date(v) > this.clock.now() ? new Date(v) : undefined;
  }

  history(limit = 10): Notification[] {
    return this.db.select().from(notifications).orderBy(desc(notifications.createdAt)).limit(limit).all();
  }

  get(dedupeKey: string): Notification | undefined {
    return this.db.select().from(notifications).where(eq(notifications.dedupeKey, dedupeKey)).get();
  }

  private async deliverDue(): Promise<number> {
    if (!this.notifier || this.pausedUntil()) return 0;
    const due = this.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.status, 'pending'), lte(notifications.nextAttemptAt, this.clock.now().toISOString())))
      .orderBy(asc(notifications.createdAt))
      .all();
    let sent = 0;
    for (const n of due) if (await this.deliver(n, this.notifier)) sent++;
    return sent;
  }

  private async deliver(n: Notification, notifier: Notifier): Promise<boolean> {
    const claimed = this.db
      .update(notifications)
      .set({ status: 'sending', attempts: n.attempts + 1, updatedAt: this.clock.now().toISOString() })
      .where(and(eq(notifications.id, n.id), eq(notifications.status, 'pending')))
      .returning()
      .get();
    if (!claimed) return false;
    const log = this.logger.child({ notificationId: n.id, dedupeKey: n.dedupeKey, kind: n.kind, attempt: claimed.attempts });
    try {
      // A transport that never answers must not block the queue: time out and retry with the same key.
      let timer: NodeJS.Timeout | undefined;
      const res = await Promise.race([
        notifier.send({ content: n.content, confirmations: n.confirmations ?? undefined }, idempotencyKey(n.id)),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Delivery timed out after ${this.sendTimeoutMs} ms`)), this.sendTimeoutMs);
        }),
      ]).finally(() => clearTimeout(timer));
      const now = this.clock.now().toISOString();
      this.db
        .update(notifications)
        .set({ status: 'sent', sentAt: now, transportId: res.id, error: null, updatedAt: now })
        .where(eq(notifications.id, n.id))
        .run();
      log.info('Notification sent');
      return true;
    } catch (err) {
      const now = this.clock.now();
      const failed = claimed.attempts >= MAX_ATTEMPTS;
      this.db
        .update(notifications)
        .set({
          status: failed ? 'failed' : 'pending',
          error: errorMessage(err),
          nextAttemptAt: new Date(now.getTime() + retryDelayMs(claimed.attempts)).toISOString(),
          updatedAt: now.toISOString(),
        })
        .where(eq(notifications.id, n.id))
        .run();
      log.error({ err, failed }, 'Notification delivery failed');
      return false;
    }
  }
}
