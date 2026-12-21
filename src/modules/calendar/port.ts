/** Owner's calendar, whatever the provider (Google Calendar today). */
export interface CalendarEvent {
  id: string;
  /** External text: untrusted. */
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  location?: string;
  /** External text: untrusted. */
  description?: string;
  link?: string;
  /** Version token: an update with a stale etag fails with a conflict. */
  etag?: string;
}

export interface CalendarEventInput {
  title: string;
  start: Date;
  end: Date;
  location?: string;
  description?: string;
}

export interface CalendarPort {
  /** Events overlapping [from, to), recurring events expanded, ordered by start. */
  list(from: Date, to: Date): Promise<CalendarEvent[]>;
  get(id: string): Promise<CalendarEvent>;
  create(input: CalendarEventInput): Promise<CalendarEvent>;
  update(id: string, patch: Partial<CalendarEventInput>, etag?: string): Promise<CalendarEvent>;
  delete(id: string): Promise<void>;
}
