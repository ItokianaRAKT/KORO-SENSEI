import { and, eq } from 'drizzle-orm';
import { DateTime } from 'luxon';
import type { Clock } from '../../core/clock.js';
import { UserError } from '../../core/errors.js';
import { newId, pickByPrefix } from '../../core/ids.js';
import type { TimeZone } from '../../core/time.js';
import type { Db } from '../../db/client.js';
import { frequencySchema, habitLogs, habits, type Frequency } from './schema.js';

export type Habit = typeof habits.$inferSelect;
export interface HabitStatus extends Habit {
  doneToday: boolean;
  dueToday: boolean;
  streak: number;
  /** Share of due periods honoured over the last 30 days (0-100). */
  rate30: number;
  thisWeek: number;
}

const STATS_DAYS = 30;

export function describeFrequency(f: Frequency): string {
  if (f.type === 'daily') return 'chaque jour';
  if (f.type === 'weekly') return `${f.times}×/semaine`;
  const names = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'];
  return f.days.map((d) => names[d - 1]).join(', ');
}

export class HabitService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly tz: TimeZone,
  ) {}

  async create(input: { title: string; frequency: Frequency }): Promise<Habit> {
    const title = input.title.trim();
    if (!title) throw new UserError('Titre d’habitude requis.');
    const now = this.clock.now().toISOString();
    const row: Habit = { id: newId(), title, frequency: frequencySchema.parse(input.frequency), active: true, createdAt: now, updatedAt: now };
    await this.db.insert(habits).values(row);
    return row;
  }

  async find(idPrefix: string): Promise<Habit> {
    return pickByPrefix(await this.db.select().from(habits), idPrefix, 'Habitude');
  }

  async setActive(idPrefix: string, active: boolean): Promise<Habit> {
    const h = await this.find(idPrefix);
    await this.db.update(habits).set({ active, updatedAt: this.clock.now().toISOString() }).where(eq(habits.id, h.id));
    return { ...h, active };
  }

  /** Records the habit for a local date (today by default). */
  async log(idPrefix: string, date?: string, note?: string): Promise<Habit> {
    const h = await this.find(idPrefix);
    const day = date ?? this.today();
    if (!DateTime.fromISO(day).isValid) throw new UserError(`Date invalide : ${day}`);
    if (day > this.today()) throw new UserError('Impossible de noter une habitude dans le futur.');
    const now = this.clock.now().toISOString();
    const inserted = await this.db
      .insert(habitLogs)
      .values({ id: newId(), habitId: h.id, date: day, note: note ?? null, createdAt: now, updatedAt: now })
      .onConflictDoNothing()
      .returning({ id: habitLogs.id });
    if (inserted.length === 0) throw new UserError(`« ${h.title} » est déjà noté pour le ${day}.`);
    return h;
  }

  async unlog(idPrefix: string, date?: string): Promise<Habit> {
    const h = await this.find(idPrefix);
    const removed = await this.db
      .delete(habitLogs)
      .where(and(eq(habitLogs.habitId, h.id), eq(habitLogs.date, date ?? this.today())))
      .returning({ id: habitLogs.id });
    if (removed.length === 0) throw new UserError('Rien à annuler pour cette date.');
    return h;
  }

  async status(idPrefix: string): Promise<HabitStatus> {
    return this.withStatus(await this.find(idPrefix));
  }

  async list(includeInactive = false): Promise<HabitStatus[]> {
    const rows = (await this.db.select().from(habits)).filter((h) => includeInactive || h.active);
    return Promise.all(rows.map((h) => this.withStatus(h)));
  }

  /** Active habits still expected today. */
  async pendingToday(): Promise<HabitStatus[]> {
    return (await this.list()).filter((h) => h.dueToday && !h.doneToday);
  }

  private async withStatus(h: Habit): Promise<HabitStatus> {
    const dates = new Set((await this.db.select({ date: habitLogs.date }).from(habitLogs).where(eq(habitLogs.habitId, h.id))).map((r) => r.date));
    const today = this.tz.local(this.clock.now()).startOf('day');
    const thisWeek = this.countWeek(dates, today);
    const doneToday = dates.has(today.toISODate() as string);
    const f = h.frequency;
    const dueToday = f.type === 'weekly' ? thisWeek < f.times || doneToday : f.type === 'daily' || f.days.includes(today.weekday);
    return { ...h, doneToday, dueToday, streak: this.streak(f, dates, today), rate30: this.rate(f, dates, today), thisWeek };
  }

  private streak(f: Frequency, dates: Set<string>, today: DateTime): number {
    if (f.type === 'weekly') {
      // Current week counts once satisfied; otherwise the streak is carried by previous weeks.
      let week = this.countWeek(dates, today) >= f.times ? today : today.minus({ weeks: 1 });
      let n = 0;
      while (this.countWeek(dates, week) >= f.times) {
        n++;
        week = week.minus({ weeks: 1 });
      }
      return n;
    }
    const isDue = (d: DateTime) => f.type === 'daily' || f.days.includes(d.weekday);
    // Today not done yet does not break the streak.
    let day = dates.has(today.toISODate() as string) ? today : today.minus({ days: 1 });
    let n = 0;
    for (let i = 0; i < 3660; i++, day = day.minus({ days: 1 })) {
      if (!isDue(day)) continue;
      if (!dates.has(day.toISODate() as string)) break;
      n++;
    }
    return n;
  }

  private rate(f: Frequency, dates: Set<string>, today: DateTime): number {
    if (f.type === 'weekly') {
      const weeks = Array.from({ length: 4 }, (_, i) => today.minus({ weeks: i + 1 }));
      return Math.round((100 * weeks.filter((w) => this.countWeek(dates, w) >= f.times).length) / weeks.length);
    }
    let due = 0;
    let done = 0;
    for (let i = 1; i <= STATS_DAYS; i++) {
      const d = today.minus({ days: i });
      if (f.type === 'weekdays' && !f.days.includes(d.weekday)) continue;
      due++;
      if (dates.has(d.toISODate() as string)) done++;
    }
    return due ? Math.round((100 * done) / due) : 0;
  }

  private countWeek(dates: Set<string>, inWeek: DateTime): number {
    const start = inWeek.startOf('week');
    return Array.from({ length: 7 }, (_, i) => start.plus({ days: i }).toISODate() as string).filter((d) => dates.has(d)).length;
  }

  private today(): string {
    return this.tz.localDate(this.clock.now());
  }
}
