import { eq, inArray } from 'drizzle-orm';
import type { Clock } from '../../core/clock.js';
import { UserError } from '../../core/errors.js';
import { newId, pickByPrefix } from '../../core/ids.js';
import type { TimeZone } from '../../core/time.js';
import type { Db } from '../../db/client.js';
import type { ReminderService } from '../reminders/service.js';
import { commitments, type CommitmentStatus } from './schema.js';

export type Commitment = typeof commitments.$inferSelect & { late: boolean };

const TARGET = 'commitment';
/** Default reminders before the due date, in minutes. */
export const DEFAULT_REMIND_BEFORE = [24 * 60, 60];

export class CommitmentService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly tz: TimeZone,
    private readonly reminders: ReminderService,
  ) {}

  async create(input: { description: string; context?: string; counterpart?: string; dueAt?: Date; remindBefore?: number[] }): Promise<Commitment> {
    const description = input.description.trim();
    if (!description) throw new UserError('Description requise.');
    const now = this.clock.now().toISOString();
    const row = {
      id: newId(),
      description,
      context: input.context?.trim() ?? '',
      counterpart: input.counterpart?.trim() || null,
      dueAt: input.dueAt?.toISOString() ?? null,
      status: 'open' as const,
      doneAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await this.db.transaction(async () => {
      await this.db.insert(commitments).values(row);
      await this.armReminders(row, input.remindBefore ?? DEFAULT_REMIND_BEFORE);
    });
    return this.withLate(row);
  }

  async find(idPrefix: string): Promise<Commitment> {
    return this.withLate(pickByPrefix(await this.db.select().from(commitments), idPrefix, 'Engagement'));
  }

  /** Open commitments by default, late first then by due date. */
  async list(statuses: CommitmentStatus[] = ['open']): Promise<Commitment[]> {
    return (await this.db.select().from(commitments).where(inArray(commitments.status, statuses)))
      .map((c) => this.withLate(c))
      .sort((a, b) => Number(b.late) - Number(a.late) || (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9'));
  }

  async late(): Promise<Commitment[]> {
    return (await this.list()).filter((c) => c.late);
  }

  async setStatus(idPrefix: string, status: CommitmentStatus): Promise<Commitment> {
    const c = await this.find(idPrefix);
    if (c.status === status) return c;
    const now = this.clock.now().toISOString();
    await this.db.transaction(async () => {
      await this.db.update(commitments).set({ status, doneAt: status === 'done' ? now : null, updatedAt: now }).where(eq(commitments.id, c.id));
      // A kept or cancelled commitment needs no more reminders; reopening re-arms them.
      if (status === 'open') await this.armReminders(c, DEFAULT_REMIND_BEFORE);
      else await this.clearReminders(c.id);
    });
    return this.find(c.id);
  }

  async reschedule(idPrefix: string, dueAt: Date | null, remindBefore = DEFAULT_REMIND_BEFORE): Promise<Commitment> {
    const c = await this.find(idPrefix);
    await this.db.transaction(async () => {
      await this.db
        .update(commitments)
        .set({ dueAt: dueAt?.toISOString() ?? null, updatedAt: this.clock.now().toISOString() })
        .where(eq(commitments.id, c.id));
      await this.clearReminders(c.id);
      if (c.status === 'open') await this.armReminders({ ...c, dueAt: dueAt?.toISOString() ?? null }, remindBefore);
    });
    return this.find(c.id);
  }

  private async armReminders(c: { id: string; description: string; counterpart: string | null; dueAt: string | null }, before: number[]): Promise<void> {
    if (!c.dueAt) return;
    const due = new Date(c.dueAt);
    const who = c.counterpart ? ` (envers ${c.counterpart})` : '';
    for (const minutes of before) {
      const at = new Date(due.getTime() - minutes * 60_000);
      if (at <= this.clock.now()) continue;
      await this.reminders.create({
        message: `Engagement${who} : ${c.description} — échéance ${this.tz.format(due)}`,
        at,
        targetType: TARGET,
        targetId: c.id,
      });
    }
  }

  private async clearReminders(id: string): Promise<void> {
    for (const r of await this.reminders.forTarget(TARGET, id)) await this.reminders.delete(r.id);
  }

  private withLate(c: typeof commitments.$inferSelect): Commitment {
    return { ...c, late: c.status === 'open' && c.dueAt !== null && new Date(c.dueAt) < this.clock.now() };
  }
}
