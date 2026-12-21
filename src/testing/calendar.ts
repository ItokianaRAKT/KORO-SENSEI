import { IntegrationError } from '../integrations/errors.js';
import type { CalendarEvent, CalendarEventInput, CalendarPort } from '../modules/calendar/port.js';

/** In-memory calendar with etags, like Google Calendar. */
export class FakeCalendar implements CalendarPort {
  readonly events: CalendarEvent[] = [];
  private n = 0;

  add(e: Omit<CalendarEvent, 'id' | 'etag' | 'allDay'> & { allDay?: boolean; id?: string }): CalendarEvent {
    const event = { allDay: false, ...e, id: e.id ?? `evt${String(++this.n).padStart(5, '0')}`, etag: '"1"' };
    this.events.push(event);
    return event;
  }

  async list(from: Date, to: Date) {
    return this.events.filter((e) => e.start < to && e.end > from).sort((a, b) => a.start.getTime() - b.start.getTime());
  }
  async get(id: string) {
    const e = this.events.find((x) => x.id === id);
    if (!e) throw new IntegrationError('Google', 'not_found');
    return e;
  }
  async create(input: CalendarEventInput) {
    return this.add(input);
  }
  async update(id: string, patch: Partial<CalendarEventInput>, etag?: string) {
    const e = await this.get(id);
    if (etag && etag !== e.etag) throw new IntegrationError('Google', 'conflict', undefined, 412);
    Object.assign(e, patch, { etag: `"${Number(JSON.parse(e.etag as string)) + 1}"` });
    return e;
  }
  async delete(id: string) {
    const i = this.events.findIndex((x) => x.id === id);
    if (i < 0) throw new IntegrationError('Google', 'not_found');
    this.events.splice(i, 1);
  }
}
