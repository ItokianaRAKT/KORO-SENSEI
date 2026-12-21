import { DateTime } from 'luxon';
import type { Clock } from '../../core/clock.js';
import { UserError } from '../../core/errors.js';
import { pickByPrefix } from '../../core/ids.js';
import type { TimeZone } from '../../core/time.js';
import type { CalendarEvent, CalendarEventInput, CalendarPort } from './port.js';

const DAY = 86_400_000;

export interface Scheduled {
  event: CalendarEvent;
  /** Timed events overlapping the new slot. */
  conflicts: CalendarEvent[];
}

/** Owner's calendar: reading, availability and changes with conflict detection. Works only once connected. */
export class CalendarService {
  constructor(
    private readonly port: CalendarPort,
    private readonly isConnected: () => Promise<boolean>,
    private readonly clock: Clock,
    private readonly tz: TimeZone,
  ) {}

  connected(): Promise<boolean> {
    return this.isConnected();
  }

  /** Events of `days` local days from `date`. */
  async agenda(date: string, days = 1): Promise<CalendarEvent[]> {
    const from = this.tz.atLocal(date, 0);
    const to = DateTime.fromJSDate(from, { zone: this.tz.zone }).plus({ days }).toJSDate();
    return this.port.list(from, to);
  }

  /**
   * Busy minutes of a local date (timed events only: all-day events such as holidays or birthdays do not block).
   * Empty when the calendar is not connected.
   */
  async busyWindows(date: string): Promise<{ start: number; end: number }[]> {
    if (!(await this.isConnected())) return [];
    const dayStart = this.tz.atLocal(date, 0).getTime();
    return (await this.agenda(date))
      .filter((e) => !e.allDay)
      .map((e) => ({ start: Math.max(0, Math.floor((e.start.getTime() - dayStart) / 60_000)), end: Math.min(1440, Math.ceil((e.end.getTime() - dayStart) / 60_000)) }))
      .filter((w) => w.end > w.start);
  }

  async conflicts(start: Date, end: Date, ignoreId?: string): Promise<CalendarEvent[]> {
    return (await this.port.list(start, end)).filter((e) => !e.allDay && e.id !== ignoreId && e.start < end && e.end > start);
  }

  async create(input: CalendarEventInput): Promise<Scheduled> {
    const title = input.title.trim();
    if (!title) throw new UserError('Titre d’événement requis.');
    this.checkSlot(input.start, input.end);
    const conflicts = await this.conflicts(input.start, input.end);
    return { event: await this.port.create({ ...input, title }), conflicts };
  }

  /** Moves an event; without `end`, keeps its duration. Fails if the event changed meanwhile. */
  async move(idPrefix: string, start: Date, end?: Date): Promise<Scheduled> {
    const current = await this.find(idPrefix);
    const newEnd = end ?? new Date(start.getTime() + (current.end.getTime() - current.start.getTime()));
    this.checkSlot(start, newEnd);
    const conflicts = await this.conflicts(start, newEnd, current.id);
    return { event: await this.port.update(current.id, { start, end: newEnd }, current.etag), conflicts };
  }

  async update(idPrefix: string, patch: { title?: string; location?: string; description?: string }): Promise<CalendarEvent> {
    const current = await this.find(idPrefix);
    if (patch.title !== undefined && !patch.title.trim()) throw new UserError('Titre d’événement requis.');
    return this.port.update(current.id, patch, current.etag);
  }

  async delete(idPrefix: string): Promise<CalendarEvent> {
    const current = await this.find(idPrefix);
    await this.port.delete(current.id);
    return current;
  }

  /** Full id, or a prefix of an event between 7 days ago and 60 days ahead. */
  async find(idPrefix: string): Promise<CalendarEvent> {
    const now = this.clock.now().getTime();
    const near = await this.port.list(new Date(now - 7 * DAY), new Date(now + 60 * DAY));
    const exact = near.find((e) => e.id === idPrefix.trim());
    return exact ?? (near.some((e) => e.id.startsWith(idPrefix.trim())) ? pickByPrefix(near, idPrefix, 'Événement') : this.port.get(idPrefix.trim()));
  }

  private checkSlot(start: Date, end: Date): void {
    if (end <= start) throw new UserError('La fin doit être après le début.');
    if (end.getTime() - start.getTime() > 14 * DAY) throw new UserError('Événement trop long (14 jours maximum).');
  }
}
