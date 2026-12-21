import type { TimeZone } from '../../core/time.js';
import type { CalendarEvent, CalendarEventInput, CalendarPort } from '../../modules/calendar/port.js';
import { collectPages } from '../http.js';
import type { GoogleAuth } from './oauth.js';

const BASE = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

interface GTime {
  dateTime?: string;
  date?: string;
}
interface GEvent {
  id: string;
  etag?: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  start: GTime;
  end: GTime;
}

/** Google Calendar (primary calendar) over its REST API. */
export class GoogleCalendar implements CalendarPort {
  constructor(
    private readonly auth: GoogleAuth,
    private readonly tz: TimeZone,
  ) {}

  async list(from: Date, to: Date): Promise<CalendarEvent[]> {
    const events = await collectPages(async (pageToken) => {
      const r = await this.auth.request<{ items?: GEvent[]; nextPageToken?: string }>({
        url: BASE,
        query: { timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: true, orderBy: 'startTime', maxResults: 250, pageToken },
      });
      return { items: r.items ?? [], next: r.nextPageToken };
    });
    return events.filter((e) => e.status !== 'cancelled').map((e) => this.toEvent(e));
  }

  async get(id: string): Promise<CalendarEvent> {
    return this.toEvent(await this.auth.request<GEvent>({ url: `${BASE}/${encodeURIComponent(id)}` }));
  }

  async create(input: CalendarEventInput): Promise<CalendarEvent> {
    return this.toEvent(await this.auth.request<GEvent>({ method: 'POST', url: BASE, body: this.toBody(input) }));
  }

  async update(id: string, patch: Partial<CalendarEventInput>, etag?: string): Promise<CalendarEvent> {
    return this.toEvent(
      await this.auth.request<GEvent>({ method: 'PATCH', url: `${BASE}/${encodeURIComponent(id)}`, body: this.toBody(patch), headers: etag ? { 'if-match': etag } : undefined }),
    );
  }

  async delete(id: string): Promise<void> {
    await this.auth.request({ method: 'DELETE', url: `${BASE}/${encodeURIComponent(id)}` });
  }

  private toBody(p: Partial<CalendarEventInput>): Record<string, unknown> {
    const body: Record<string, unknown> = {};
    if (p.title !== undefined) body.summary = p.title;
    if (p.description !== undefined) body.description = p.description;
    if (p.location !== undefined) body.location = p.location;
    if (p.start) body.start = { dateTime: p.start.toISOString(), timeZone: this.tz.zone };
    if (p.end) body.end = { dateTime: p.end.toISOString(), timeZone: this.tz.zone };
    return body;
  }

  private toEvent(e: GEvent): CalendarEvent {
    const allDay = !e.start.dateTime;
    const at = (t: GTime) => (t.dateTime ? new Date(t.dateTime) : this.tz.atLocal(t.date as string, 0));
    return {
      id: e.id,
      title: e.summary ?? '(sans titre)',
      start: at(e.start),
      end: at(e.end),
      allDay,
      location: e.location,
      description: e.description,
      link: e.htmlLink,
      etag: e.etag,
    };
  }
}
