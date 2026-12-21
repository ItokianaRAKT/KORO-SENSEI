import { and, eq, inArray } from 'drizzle-orm';
import type { Clock } from '../../core/clock.js';
import { UserError } from '../../core/errors.js';
import { newId, pickByPrefix } from '../../core/ids.js';
import type { TimeZone } from '../../core/time.js';
import type { Db } from '../../db/client.js';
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

  create(input: { message: string; at: Date; repeat?: Repeat; targetType?: string; targetId?: string }): Reminder {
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
    this.db.transaction(() => {
      this.db.insert(reminders).values(row).run();
      this.arm(row, input.at);
    });
    return row;
  }

  list(statuses: Reminder['status'][] = ['active', 'paused']): (Reminder & { nextAt?: Date })[] {
    return this.db
      .select()
      .from(reminders)
      .where(inArray(reminders.status, statuses))
      .all()
      .map((r) => {
        const job = this.scheduler.get(jobKey(r.id));
        return { ...r, nextAt: r.status === 'active' && job?.status === 'pending' ? new Date(job.runAt) : undefined };
      })
      .sort((a, b) => (a.nextAt?.getTime() ?? Infinity) - (b.nextAt?.getTime() ?? Infinity));
  }

  find(idPrefix: string): Reminder {
    return pickByPrefix(this.db.select().from(reminders).where(inArray(reminders.status, ['active', 'paused'])).all(), idPrefix, 'Rappel');
  }

  /** Reminders attached to another entity (e.g. a commitment). */
  forTarget(targetType: string, targetId: string): Reminder[] {
    return this.db
      .select()
      .from(reminders)
      .where(and(eq(reminders.targetType, targetType), eq(reminders.targetId, targetId), inArray(reminders.status, ['active', 'paused'])))
      .all();
  }

  pause(idPrefix: string): Reminder {
    const r = this.find(idPrefix);
    if (r.status !== 'active') throw new UserError('Ce rappel est déjà en pause.');
    this.scheduler.cancel(jobKey(r.id));
    return this.setStatus(r, 'paused');
  }

  resume(idPrefix: string): Reminder {
    const r = this.find(idPrefix);
    if (r.status !== 'paused') throw new UserError('Ce rappel n’est pas en pause.');
    const now = this.clock.now();
    const first = new Date(r.firstAt);
    // One-shot whose time passed during the pause: fire now rather than never.
    const at = r.recurrence ? undefined : first > now ? first : now;
    this.arm(r, at);
    return this.setStatus(r, 'active');
  }

  delete(idPrefix: string): Reminder {
    const r = this.find(idPrefix);
    this.scheduler.cancel(jobKey(r.id));
    return this.setStatus(r, 'deleted');
  }

  private arm(r: Reminder, at?: Date): void {
    const runAt = at ?? this.nextRecurring(r);
    this.scheduler.reschedule({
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

  private setStatus(r: Reminder, status: Reminder['status']): Reminder {
    const updatedAt = this.clock.now().toISOString();
    this.db.update(reminders).set({ status, updatedAt }).where(eq(reminders.id, r.id)).run();
    return { ...r, status, updatedAt };
  }

  /** Job handler: idempotent thanks to the per-occurrence dedupe key. */
  private fire(ctx: JobContext): void {
    const r = this.db.select().from(reminders).where(eq(reminders.id, String(ctx.payload.reminderId))).get();
    if (!r || r.status !== 'active') return;
    const late =
      ctx.lateByMs > LATE_NOTICE_MS ? `\n_(prévu ${this.tz.format(ctx.scheduledFor)} — envoyé en retard après une interruption)_` : '';
    this.notifications.enqueue({
      dedupeKey: `reminder:${r.id}:${ctx.scheduledFor.toISOString()}`,
      kind: 'reminder',
      content: `⏰ **Rappel** : ${r.message}${late}`,
    });
    if (!r.recurrence) this.setStatus(r, 'done');
  }
}
