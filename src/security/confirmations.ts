import { and, eq, lte } from 'drizzle-orm';
import type { Clock } from '../core/clock.js';
import { NotFoundError, UserError } from '../core/errors.js';
import { newId } from '../core/ids.js';
import { type Db, first } from '../db/client.js';
import { pendingConfirmations } from './schema.js';

export type PendingConfirmation = typeof pendingConfirmations.$inferSelect;

const DEFAULT_TTL_MS = 24 * 3_600_000;

export class ConfirmationService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
  ) {}

  async create(input: { action: string; capability: string; summary: string; payload: unknown }, ttlMs = DEFAULT_TTL_MS) {
    const now = this.clock.now();
    const row = {
      id: newId(),
      ...input,
      status: 'pending' as const,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
    };
    await this.db.insert(pendingConfirmations).values(row);
    return row;
  }

  async pending(): Promise<PendingConfirmation[]> {
    await this.expire();
    return this.db.select().from(pendingConfirmations).where(eq(pendingConfirmations.status, 'pending'));
  }

  /**
   * Atomically moves a pending confirmation to approved/rejected.
   * Returns the row only if this call made the transition (a double click resolves once).
   */
  async resolve(id: string, approve: boolean): Promise<PendingConfirmation> {
    await this.expire();
    const status = approve ? 'approved' : 'rejected';
    const updated = await this.db
      .update(pendingConfirmations)
      .set({ status, updatedAt: this.clock.now().toISOString() })
      .where(and(eq(pendingConfirmations.id, id), eq(pendingConfirmations.status, 'pending')))
      .returning()
      .then(first);
    if (updated) return updated;
    const existing = await this.db.select().from(pendingConfirmations).where(eq(pendingConfirmations.id, id)).then(first);
    if (!existing) throw new NotFoundError('Confirmation', id);
    throw new UserError(`Cette demande est déjà ${existing.status === 'expired' ? 'expirée' : 'traitée'}.`);
  }

  private async expire(): Promise<void> {
    const now = this.clock.now().toISOString();
    await this.db
      .update(pendingConfirmations)
      .set({ status: 'expired', updatedAt: now })
      .where(and(eq(pendingConfirmations.status, 'pending'), lte(pendingConfirmations.expiresAt, now)));
  }
}
