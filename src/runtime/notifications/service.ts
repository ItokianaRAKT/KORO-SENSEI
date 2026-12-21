import { createHash } from 'node:crypto';
import { and, asc, desc, eq, lt, lte, or } from 'drizzle-orm';
import type { Clock } from '../../core/clock.js';
import { errorMessage } from '../../core/errors.js';
import { newId } from '../../core/ids.js';
import type { Logger } from '../../core/logger.js';
import type { SettingsService } from '../../core/settings.js';
import { detached, type Db, first } from '../../db/client.js';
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
/** A `sending` row older than this was abandoned by a stopped process and is retried. */
const SEND_LEASE_MS = 2 * 60_000;
const PAUSE_KEY = 'notifications.paused_until';
const retryDelayMs = (attempt: number) => Math.min(30_000 * 2 ** (attempt - 1), 30 * 60_000);

/** Short stable key for transports with size limits (Discord nonce ≤ 25 chars). */
export const idempotencyKey = (id: string) => createHash('sha256').update(id).digest('hex').slice(0, 20);

/**
 * Transactional outbox.
 * - `dedupe_key` UNIQUE: a logical notification is enqueued at most once.
 * - Delivery state machine: pending → sending → sent | pending (retry) | failed.
 * - A row left `sending` by a crashed process is retried once its lease expires, with the same
 *   idempotency key, so the transport can drop the duplicate (Discord: nonce, only within a few minutes).
 * - Claims are atomic: several processes sharing the database never send the same row concurrently.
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
  async enqueue(input: EnqueueInput): Promise<boolean> {
    const now = this.clock.now().toISOString();
    const inserted = await this.db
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
      .returning({ id: notifications.id });
    if (inserted.length === 0) {
      this.logger.debug({ dedupeKey: input.dedupeKey }, 'Notification already enqueued');
      return false;
    }
    // Detached: enqueue may run inside a transaction that will be closed when the flush runs.
    void detached(() => this.flush()).catch((err: unknown) => this.logger.error({ err }, 'Flush failed'));
    return true;
  }

  /** Delivers due notifications. Concurrent calls share one pass. Returns the number sent. */
  flush(): Promise<number> {
    this.flushing ??= this.deliverDue().finally(() => (this.flushing = undefined));
    return this.flushing;
  }

  async pause(until?: Date): Promise<void> {
    await this.settings.set(PAUSE_KEY, (until ?? new Date('9999-12-31T00:00:00Z')).toISOString());
  }

  async resume(): Promise<void> {
    await this.settings.delete(PAUSE_KEY);
    // Detached: enqueue may run inside a transaction that will be closed when the flush runs.
    void detached(() => this.flush()).catch((err: unknown) => this.logger.error({ err }, 'Flush failed'));
  }

  async pausedUntil(): Promise<Date | undefined> {
    const v = await this.settings.get<string | null>(PAUSE_KEY, null);
    return v && new Date(v) > this.clock.now() ? new Date(v) : undefined;
  }

  async history(limit = 10): Promise<Notification[]> {
    return this.db.select().from(notifications).orderBy(desc(notifications.createdAt)).limit(limit);
  }

  async get(dedupeKey: string): Promise<Notification | undefined> {
    return this.db.select().from(notifications).where(eq(notifications.dedupeKey, dedupeKey)).then(first);
  }

  private async deliverDue(): Promise<number> {
    if (!this.notifier || (await this.pausedUntil())) return 0;
    const now = this.clock.now().toISOString();
    const due = await this.db
      .select()
      .from(notifications)
      .where(
        or(
          and(eq(notifications.status, 'pending'), lte(notifications.nextAttemptAt, now)),
          and(eq(notifications.status, 'sending'), lt(notifications.nextAttemptAt, now)), // abandoned by a stopped process
        ),
      )
      .orderBy(asc(notifications.createdAt));
    let sent = 0;
    for (const n of due) if (await this.deliver(n, this.notifier)) sent++;
    return sent;
  }

  private async deliver(n: Notification, notifier: Notifier): Promise<boolean> {
    const start = this.clock.now();
    // While `sending`, next_attempt_at is the claim's lease.
    const claimed = await this.db
      .update(notifications)
      .set({
        status: 'sending',
        attempts: n.attempts + 1,
        nextAttemptAt: new Date(start.getTime() + SEND_LEASE_MS).toISOString(),
        updatedAt: start.toISOString(),
      })
      // Compare-and-set on the row as read: a new claim always moves next_attempt_at forward.
      .where(and(eq(notifications.id, n.id), eq(notifications.status, n.status), eq(notifications.nextAttemptAt, n.nextAttemptAt)))
      .returning()
      .then(first);
    if (!claimed) return false;
    const log = this.logger.child({ notificationId: n.id, dedupeKey: n.dedupeKey, kind: n.kind, attempt: claimed.attempts });
    if (n.status === 'sending') log.warn('Retrying a delivery interrupted by a stopped process (transport-level dedupe)');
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
      await this.db
        .update(notifications)
        .set({ status: 'sent', sentAt: now, transportId: res.id, error: null, updatedAt: now })
        .where(eq(notifications.id, n.id));
      log.info('Notification sent');
      return true;
    } catch (err) {
      const now = this.clock.now();
      const failed = claimed.attempts >= MAX_ATTEMPTS;
      await this.db
        .update(notifications)
        .set({
          status: failed ? 'failed' : 'pending',
          error: errorMessage(err),
          nextAttemptAt: new Date(now.getTime() + retryDelayMs(claimed.attempts)).toISOString(),
          updatedAt: now.toISOString(),
        })
        .where(eq(notifications.id, n.id));
      log.error({ err, failed }, 'Notification delivery failed');
      return false;
    }
  }
}
