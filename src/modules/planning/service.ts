import { and, eq, gte, lte } from 'drizzle-orm';
import { DateTime } from 'luxon';
import type { Clock } from '../../core/clock.js';
import { UserError } from '../../core/errors.js';
import { newId, pickByPrefix } from '../../core/ids.js';
import type { TimeZone } from '../../core/time.js';
import { type Db, first } from '../../db/client.js';
import type { CommitmentService } from '../commitments/service.js';
import type { ReminderService } from '../reminders/service.js';
import type { Task, TaskService } from '../tasks/service.js';
import { availability, availabilityExceptions, plans, type PlanBlock, type PlanContent } from './schema.js';

export type Plan = typeof plans.$inferSelect;
type Window = { start: number; end: number }; // minutes after local midnight

const DEFAULT_ESTIMATE_MIN = 30;
const prio = { high: 0, medium: 1, low: 2 } as const;

export function parseHm(s: string): number {
  const m = /^(\d{1,2})[:h](\d{2})$/.exec(s.trim());
  if (!m || Number(m[1]) > 24 || Number(m[2]) > 59) throw new UserError(`Heure invalide : ${s} (format HH:mm)`);
  return Number(m[1]) * 60 + Number(m[2]);
}
const hm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

function subtract(windows: Window[], cut: Window): Window[] {
  return windows.flatMap((w) =>
    cut.end <= w.start || cut.start >= w.end
      ? [w]
      : [
          ...(cut.start > w.start ? [{ start: w.start, end: cut.start }] : []),
          ...(cut.end < w.end ? [{ start: cut.end, end: w.end }] : []),
        ],
  );
}

function merge(windows: Window[]): Window[] {
  const sorted = [...windows].sort((a, b) => a.start - b.start);
  const out: Window[] = [];
  for (const w of sorted) {
    const last = out.at(-1);
    if (last && w.start <= last.end) last.end = Math.max(last.end, w.end);
    else out.push({ ...w });
  }
  return out;
}

export class PlanningService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly tz: TimeZone,
    private readonly tasks: TaskService,
    private readonly commitments: CommitmentService,
    private readonly reminders: ReminderService,
    /** Owner's calendar, when connected: its timed events are not free time. */
    private readonly calendar?: { busyWindows(date: string): Promise<Window[]> },
  ) {}

  // ---- availability ----

  async addAvailability(weekday: number, start: string, end: string): Promise<void> {
    if (weekday < 1 || weekday > 7) throw new UserError('Jour invalide (1 = lundi … 7 = dimanche).');
    if (parseHm(end) <= parseHm(start)) throw new UserError('La fin doit être après le début.');
    const now = this.clock.now().toISOString();
    await this.db.insert(availability).values({ id: newId(), weekday, start, end, createdAt: now, updatedAt: now });
  }

  async clearAvailability(weekday: number): Promise<number> {
    return (await this.db.delete(availability).where(eq(availability.weekday, weekday)).returning({ id: availability.id })).length;
  }

  async weeklyAvailability(): Promise<(typeof availability.$inferSelect)[]> {
    return (await this.db.select().from(availability)).sort((a, b) => a.weekday - b.weekday || parseHm(a.start) - parseHm(b.start));
  }

  async addException(input: { date: string; kind: 'unavailable' | 'available'; start?: string; end?: string; note?: string }): Promise<void> {
    if (!DateTime.fromISO(input.date).isValid) throw new UserError(`Date invalide : ${input.date}`);
    if ((input.start === undefined) !== (input.end === undefined)) throw new UserError('Donne le début et la fin, ou aucun des deux.');
    if (input.kind === 'available' && !input.start) throw new UserError('Un créneau disponible exige un début et une fin.');
    if (input.start && input.end && parseHm(input.end) <= parseHm(input.start)) throw new UserError('La fin doit être après le début.');
    const now = this.clock.now().toISOString();
    await this.db
      .insert(availabilityExceptions)
      .values({ id: newId(), ...input, start: input.start ?? null, end: input.end ?? null, note: input.note ?? null, createdAt: now, updatedAt: now });
  }

  /** Free windows of a local date (weekly availability, exceptions, then calendar events). Calendar problems go to `issues`. */
  async freeWindows(date: string, issues?: string[]): Promise<Window[]> {
    const weekday = DateTime.fromISO(date, { zone: this.tz.zone }).weekday;
    let windows = merge(
      (await this.db.select().from(availability).where(eq(availability.weekday, weekday))).map((a) => ({ start: parseHm(a.start), end: parseHm(a.end) })),
    );
    const exceptions = await this.db.select().from(availabilityExceptions).where(eq(availabilityExceptions.date, date));
    for (const e of exceptions.filter((x) => x.kind === 'unavailable')) {
      windows = e.start && e.end ? subtract(windows, { start: parseHm(e.start), end: parseHm(e.end) }) : [];
    }
    const extra = exceptions.filter((x) => x.kind === 'available' && x.start && x.end);
    let free = merge([...windows, ...extra.map((e) => ({ start: parseHm(e.start as string), end: parseHm(e.end as string) }))]);
    try {
      for (const busy of (await this.calendar?.busyWindows(date)) ?? []) free = subtract(free, busy);
    } catch (err) {
      // The plan stays usable without the calendar, but says so.
      issues?.push(`Agenda indisponible pour le ${date} (${err instanceof Error ? err.message : String(err)}) : événements non pris en compte.`);
    }
    return free;
  }

  // ---- planning ----

  /** Greedy plan over consecutive local dates; nothing is written. */
  async build(dates: string[]): Promise<PlanContent> {
    const now = this.clock.now();
    const open = await this.tasks.list();
    const hasOpenChildren = new Set(open.filter((t) => t.parentId).map((t) => t.parentId));
    const pool = open
      .filter((t) => !hasOpenChildren.has(t.id))
      .sort((a, b) => {
        const lateA = a.dueAt && new Date(a.dueAt) < now ? 0 : 1;
        const lateB = b.dueAt && new Date(b.dueAt) < now ? 0 : 1;
        return lateA - lateB || (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9') || prio[a.priority] - prio[b.priority];
      });
    const placed = new Set<string>();
    const conflicts: string[] = [];
    const days: PlanContent['days'] = [];
    const duration = (t: Task) => t.estimateMin ?? DEFAULT_ESTIMATE_MIN;
    const issues: string[] = [];
    const free = new Map<string, Window[]>();
    for (const date of dates) free.set(date, await this.freeWindows(date, issues));

    for (const date of dates) {
      const isToday = date === this.tz.localDate(now);
      const nowMin = isToday ? Math.ceil((this.tz.local(now).hour * 60 + this.tz.local(now).minute) / 5) * 5 : 0;
      const windows = (free.get(date) ?? [])
        .map((w) => ({ start: Math.max(w.start, nowMin), end: w.end }))
        .filter((w) => w.end > w.start);
      const freeMinutes = windows.reduce((n, w) => n + w.end - w.start, 0);
      const blocks: PlanBlock[] = [];
      for (const t of pool) {
        if (placed.has(t.id)) continue;
        const w = windows.find((x) => x.end - x.start >= duration(t));
        if (!w) continue;
        const start = this.tz.atLocal(date, 0, w.start);
        const end = this.tz.atLocal(date, 0, w.start + duration(t));
        blocks.push({ start: start.toISOString(), end: end.toISOString(), taskId: t.id, title: t.title });
        placed.add(t.id);
        w.start += duration(t);
        if (t.dueAt && new Date(t.dueAt) < now) conflicts.push(`« ${t.title} » est déjà en retard (échéance ${this.tz.format(new Date(t.dueAt))}).`);
        else if (t.dueAt && end > new Date(t.dueAt))
          conflicts.push(`« ${t.title} » finira après son échéance (${this.tz.format(new Date(t.dueAt))}).`);
      }
      const endOfDay = this.tz.atLocal(date, 23, 59);
      const dueMinutes = pool.filter((t) => t.dueAt && new Date(t.dueAt) <= endOfDay).reduce((n, t) => n + duration(t), 0);
      if (dueMinutes > freeMinutes && date === dates[0])
        conflicts.push(`Surcharge le ${date} : ${dueMinutes} min de travail dû pour ${freeMinutes} min libres.`);
      days.push({ date, freeMinutes, blocks });
    }

    const last = this.tz.atLocal(dates.at(-1) as string, 23, 59);
    const longest = Math.max(0, ...[...free.values()].flat().map((w) => w.end - w.start));
    const unscheduled = pool
      .filter((t) => !placed.has(t.id))
      .map((t) => ({
        taskId: t.id,
        title: t.title,
        reason: duration(t) > longest ? `plus longue (${duration(t)} min) que tout créneau libre` : 'pas assez de temps libre',
      }));
    for (const u of unscheduled) {
      const t = pool.find((x) => x.id === u.taskId) as Task;
      if (t.dueAt && new Date(t.dueAt) <= last) conflicts.push(`« ${t.title} » (échéance ${this.tz.format(new Date(t.dueAt))}) n’a pas de créneau.`);
    }
    const first = this.tz.atLocal(dates[0] as string, 0);
    const fixed = (await this.commitments.list())
      .filter((c) => c.dueAt && new Date(c.dueAt) >= first && new Date(c.dueAt) <= last)
      .map((c) => `${this.tz.format(new Date(c.dueAt as string))} — engagement : ${c.description}`);
    return { days, unscheduled, conflicts: [...issues, ...conflicts], fixed };
  }

  /** Creates (or replaces) the proposal for a day or the week containing `date`. */
  async propose(kind: 'daily' | 'weekly', date: string): Promise<Plan> {
    const day = DateTime.fromISO(date, { zone: this.tz.zone });
    if (!day.isValid) throw new UserError(`Date invalide : ${date}`);
    const key = kind === 'daily' ? date : (day.startOf('week').toISODate() as string);
    const today = this.tz.localDate(this.clock.now());
    const dates =
      kind === 'daily'
        ? [key]
        : Array.from({ length: 7 }, (_, i) => day.startOf('week').plus({ days: i }).toISODate() as string).filter((d) => d >= today);
    if (dates.length === 0) throw new UserError('Cette semaine est déjà passée.');
    const content = await this.build(dates);
    const now = this.clock.now().toISOString();
    const existing = await this.db.select().from(plans).where(and(eq(plans.kind, kind), eq(plans.date, key))).then(first);
    if (existing) {
      await this.clearPlanReminders(existing.id);
      await this.db.update(plans).set({ content, status: 'proposed', updatedAt: now }).where(eq(plans.id, existing.id));
      return { ...existing, content, status: 'proposed', updatedAt: now };
    }
    const row: Plan = { id: newId(), kind, date: key, content, status: 'proposed', createdAt: now, updatedAt: now };
    await this.db.insert(plans).values(row);
    return row;
  }

  async find(idPrefix: string): Promise<Plan> {
    return pickByPrefix(await this.db.select().from(plans), idPrefix, 'Plan');
  }

  /** Accepting schedules a reminder at the start of each future block. */
  async accept(idPrefix: string): Promise<{ plan: Plan; reminders: number }> {
    const p = await this.find(idPrefix);
    if (p.status === 'accepted') throw new UserError('Ce plan est déjà accepté.');
    let count = 0;
    await this.db.transaction(async () => {
      for (const b of p.content.days.flatMap((d) => d.blocks)) {
        if (new Date(b.start) <= this.clock.now()) continue;
        const l = (iso: string) => hm(this.tz.local(new Date(iso)).hour * 60 + this.tz.local(new Date(iso)).minute);
        await this.reminders.create({ message: `▶️ Bloc planifié : ${b.title} (${l(b.start)}–${l(b.end)})`, at: new Date(b.start), targetType: 'plan', targetId: p.id });
        count++;
      }
      await this.db.update(plans).set({ status: 'accepted', updatedAt: this.clock.now().toISOString() }).where(eq(plans.id, p.id));
    });
    return { plan: { ...p, status: 'accepted' }, reminders: count };
  }

  async reject(idPrefix: string): Promise<Plan> {
    const p = await this.find(idPrefix);
    await this.clearPlanReminders(p.id);
    await this.db.update(plans).set({ status: 'rejected', updatedAt: this.clock.now().toISOString() }).where(eq(plans.id, p.id));
    return { ...p, status: 'rejected' };
  }

  /** Plans of a local date range (for reviews). */
  async between(from: string, to: string): Promise<Plan[]> {
    return this.db.select().from(plans).where(and(gte(plans.date, from), lte(plans.date, to)));
  }

  private async clearPlanReminders(planId: string): Promise<void> {
    for (const r of await this.reminders.forTarget('plan', planId)) await this.reminders.delete(r.id);
  }
}

export { hm };
