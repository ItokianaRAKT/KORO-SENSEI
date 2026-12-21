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

  create(input: { description: string; context?: string; counterpart?: string; dueAt?: Date; remindBefore?: number[] }): Commitment {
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
    this.db.transaction(() => {
      this.db.insert(commitments).values(row).run();
      this.armReminders(row, input.remindBefore ?? DEFAULT_REMIND_BEFORE);
    });
    return this.withLate(row);
  }

  find(idPrefix: string): Commitment {
    return this.withLate(pickByPrefix(this.db.select().from(commitments).all(), idPrefix, 'Engagement'));
  }

  /** Open commitments by default, late first then by due date. */
  list(statuses: CommitmentStatus[] = ['open']): Commitment[] {
    return this.db
      .select()
      .from(commitments)
      .where(inArray(commitments.status, statuses))
      .all()
      .map((c) => this.withLate(c))
      .sort((a, b) => Number(b.late) - Number(a.late) || (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9'));
  }

  late(): Commitment[] {
    return this.list().filter((c) => c.late);
  }

  setStatus(idPrefix: string, status: CommitmentStatus): Commitment {
    const c = this.find(idPrefix);
    if (c.status === status) return c;
    const now = this.clock.now().toISOString();
    this.db.transaction(() => {
      this.db.update(commitments).set({ status, doneAt: status === 'done' ? now : null, updatedAt: now }).where(eq(commitments.id, c.id)).run();
      // A kept or cancelled commitment needs no more reminders; reopening re-arms them.
      if (status === 'open') this.armReminders(c, DEFAULT_REMIND_BEFORE);
      else this.clearReminders(c.id);
    });
    return this.find(c.id);
  }

  reschedule(idPrefix: string, dueAt: Date | null, remindBefore = DEFAULT_REMIND_BEFORE): Commitment {
    const c = this.find(idPrefix);
    this.db.transaction(() => {
      this.db
        .update(commitments)
        .set({ dueAt: dueAt?.toISOString() ?? null, updatedAt: this.clock.now().toISOString() })
        .where(eq(commitments.id, c.id))
        .run();
      this.clearReminders(c.id);
      if (c.status === 'open') this.armReminders({ ...c, dueAt: dueAt?.toISOString() ?? null }, remindBefore);
    });
    return this.find(c.id);
  }

  private armReminders(c: { id: string; description: string; counterpart: string | null; dueAt: string | null }, before: number[]): void {
    if (!c.dueAt) return;
    const due = new Date(c.dueAt);
    const who = c.counterpart ? ` (envers ${c.counterpart})` : '';
    for (const minutes of before) {
      const at = new Date(due.getTime() - minutes * 60_000);
      if (at <= this.clock.now()) continue;
      this.reminders.create({
        message: `Engagement${who} : ${c.description} — échéance ${this.tz.format(due)}`,
        at,
        targetType: TARGET,
        targetId: c.id,
      });
    }
  }

  private clearReminders(id: string): void {
    for (const r of this.reminders.forTarget(TARGET, id)) this.reminders.delete(r.id);
  }

  private withLate(c: typeof commitments.$inferSelect): Commitment {
    return { ...c, late: c.status === 'open' && c.dueAt !== null && new Date(c.dueAt) < this.clock.now() };
  }
}
