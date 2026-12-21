import { DateTime } from 'luxon';

/**
 * All wall-clock conversions live here. Storage is always ISO UTC;
 * the owner's timezone is only used to interpret and display local time.
 */
export class TimeZone {
  constructor(readonly zone: string) {
    if (!DateTime.now().setZone(zone).isValid) throw new Error(`Invalid timezone: ${zone}`);
  }

  local(at: Date): DateTime {
    return DateTime.fromJSDate(at, { zone: this.zone });
  }

  /** YYYY-MM-DD in the owner's timezone. */
  localDate(at: Date): string {
    return this.local(at).toISODate() as string;
  }

  /** Local hour 0-23. */
  localHour(at: Date): number {
    return this.local(at).hour;
  }

  /** Hourly slot key such as 2026-12-21T09 (local). */
  hourSlot(at: Date): string {
    return this.local(at).toFormat("yyyy-MM-dd'T'HH");
  }

  /** UTC instant of a local wall time on a local date. */
  atLocal(date: string, hour: number, minute = 0): Date {
    const dt = DateTime.fromISO(date, { zone: this.zone }).set({ hour, minute, second: 0, millisecond: 0 });
    if (!dt.isValid) throw new Error(`Invalid local date: ${date}`);
    return dt.toJSDate();
  }

  /** Next occurrence (strictly after `after`) of a local wall time. */
  nextAt(after: Date, hour: number, minute = 0): Date {
    let candidate = this.local(after).set({ hour, minute, second: 0, millisecond: 0 });
    if (candidate.toMillis() <= after.getTime()) candidate = candidate.plus({ days: 1 });
    return candidate.toJSDate();
  }

  /** Parses an ISO date-time; values without offset are read as local time. */
  parse(input: string): Date {
    const dt = DateTime.fromISO(input, { zone: this.zone, setZone: false });
    if (!dt.isValid) throw new Error(`Date invalide : ${input} (format attendu ISO, ex. 2026-12-24T18:00)`);
    return dt.toJSDate();
  }

  format(at: Date): string {
    return this.local(at).setLocale('fr').toFormat("ccc d LLL yyyy 'à' HH:mm");
  }

  startOfLocalDay(at: Date): Date {
    return this.local(at).startOf('day').toJSDate();
  }
}

export const iso = (d: Date): string => d.toISOString();
