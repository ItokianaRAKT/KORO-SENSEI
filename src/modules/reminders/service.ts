import { and, eq, inArray } from 'drizzle-orm';
import type { Clock } from '../../core/clock.js';
import { UserError } from '../../core/errors.js';
import { newId, pickByPrefix } from '../../core/ids.js';
import type { TimeZone } from '../../core/time.js';
import { type Db, first } from '../../db/client.js';
import { nextOccurrence, type Recurrence } from '../../runtime/jobs/recurrence.js';
import type { JobContext, Scheduler } from '../../runtime/jobs/scheduler.js';
import type { NotificationService } from '../../runtime/notifications/service.js';
import { reminders } from './schema.js';

export type Reminder = typeof reminders.$inferSelect;
export const repeatOptions = ['none', 'daily', 'weekdays', 'weekly'] as const;
export type Repeat = (typeof repeatOptions)[number];

const JOB = 'reminder.fire';
const jobKey = (id: string) => `reminder:${id}`;
/** A reminder delivered more than this late says so. */
const LATE_NOTICE_MS = 5 * 60_000;

export class ReminderService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly tz: TimeZone,
    private readonly scheduler: Scheduler,
    private readonly notifications: NotificationService,
  ) {
    scheduler.register(JOB, (ctx) => this.fire(ctx));
  }

  /** Wall-clock recurrence anchored on the first occurrence's local time. */
  recurrenceFor(repeat: Repeat, at: Date): Recurrence | undefined {
    const l = this.tz.local(at);
    const time = { hour: l.hour, minute: l.minute };
    if (repeat === 'daily') return { kind: 'daily', ...time };
    if (repeat === 'weekly') return { kind: 'weekly', weekdays: [l.weekday], ...time };
    if (repeat === 'weekdays') return { kind: 'weekly', weekdays: [1, 2, 3, 4, 5], ...time };
    return undefined;
  }

  async create(input: { message: string; at: Date; repeat?: Repeat; targetType?: string; targetId?: string }): Promise<Reminder> {
    const message = input.message.trim();
    if (!message) throw new UserError('Le message du rappel est vide.');
    if (input.at.getTime() <= this.clock.now().getTime())
      throw new UserError(`Date passée : ${this.tz.format(input.at)}.`);
    const now = this.clock.now().toISOString();
    const row: Reminder = {
      id: newId(),
      message,
      firstAt: input.at.toISOString(),
      recurrence: this.recurrenceFor(input.repeat ?? 'none', input.at) ?? null,
      targetType: input.targetType ?? null,
      targetId: input.targetId ?? null,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    await this.db.transaction(async () => {
      await this.db.insert(reminders).values(row);
      await this.arm(row, input.at);
    });
    return row;
  }

  async list(statuses: Reminder['status'][] = ['active', 'paused']): Promise<(Reminder & { nextAt?: Date })[]> {
    const rows = await this.db.select().from(reminders).where(inArray(reminders.status, statuses));
    const withNext = await Promise.all(
      rows.map(async (r) => {
        const job = await this.scheduler.get(jobKey(r.id));
        return { ...r, nextAt: r.status === 'active' && job?.status === 'pending' ? new Date(job.runAt) : undefined };
      }),
    );
    return withNext.sort((a, b) => (a.nextAt?.getTime() ?? Infinity) - (b.nextAt?.getTime() ?? Infinity));
  }

  async find(idPrefix: string): Promise<Reminder> {
    return pickByPrefix(await this.db.select().from(reminders).where(inArray(reminders.status, ['active', 'paused'])), idPrefix, 'Rappel');
  }

  /** Reminders attached to another entity (e.g. a commitment). */
  async forTarget(targetType: string, targetId: string): Promise<Reminder[]> {
    return this.db
      .select()
      .from(reminders)
      .where(and(eq(reminders.targetType, targetType), eq(reminders.targetId, targetId), inArray(reminders.status, ['active', 'paused'])));
  }

  async pause(idPrefix: string): Promise<Reminder> {
    const r = await this.find(idPrefix);
    if (r.status !== 'active') throw new UserError('Ce rappel est déjà en pause.');
    await this.scheduler.cancel(jobKey(r.id));
    return this.setStatus(r, 'paused');
  }

  async resume(idPrefix: string): Promise<Reminder> {
    const r = await this.find(idPrefix);
    if (r.status !== 'paused') throw new UserError('Ce rappel n’est pas en pause.');
    const now = this.clock.now();
    const first = new Date(r.firstAt);
    // One-shot whose time passed during the pause: fire now rather than never.
    const at = r.recurrence ? undefined : first > now ? first : now;
    await this.arm(r, at);
    return this.setStatus(r, 'active');
  }

  async delete(idPrefix: string): Promise<Reminder> {
    const r = await this.find(idPrefix);
    await this.scheduler.cancel(jobKey(r.id));
    return this.setStatus(r, 'deleted');
  }

  private async arm(r: Reminder, at?: Date): Promise<void> {
    const runAt = at ?? this.nextRecurring(r);
    await this.scheduler.reschedule({
      type: JOB,
      dedupeKey: jobKey(r.id),
      runAt,
      recurrence: r.recurrence ?? undefined,
      payload: { reminderId: r.id },
    });
  }

  private nextRecurring(r: Reminder): Date {
    const first = new Date(r.firstAt);
    if (first > this.clock.now() || !r.recurrence) return first;
    return nextOccurrence(r.recurrence, this.clock.now(), this.tz);
  }

  private async setStatus(r: Reminder, status: Reminder['status']): Promise<Reminder> {
    const updatedAt = this.clock.now().toISOString();
    await this.db.update(reminders).set({ status, updatedAt }).where(eq(reminders.id, r.id));
    return { ...r, status, updatedAt };
  }

  /** Job handler: idempotent thanks to the per-occurrence dedupe key. */
  private async fire(ctx: JobContext): Promise<void> {
    const r = await this.db.select().from(reminders).where(eq(reminders.id, String(ctx.payload.reminderId))).then(first);
    if (!r || r.status !== 'active') return;
    const late =
      ctx.lateByMs > LATE_NOTICE_MS ? `\n_(prévu ${this.tz.format(ctx.scheduledFor)} — envoyé en retard après une interruption)_` : '';
    await this.notifications.enqueue({
      dedupeKey: `reminder:${r.id}:${ctx.scheduledFor.toISOString()}`,
      kind: 'reminder',
      content: `⏰ **Rappel** : ${r.message}${late}`,
    });
    if (!r.recurrence) await this.setStatus(r, 'done');
  }
}
