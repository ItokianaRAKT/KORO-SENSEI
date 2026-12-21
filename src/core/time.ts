import { DateTime } from 'luxon';
import { UserError } from './errors.js';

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
    if (!dt.isValid) throw new UserError(`Date invalide : ${input} (format attendu ISO, ex. 2026-12-24T18:00)`);
    return dt.toJSDate();
  }

  /**
   * Owner-friendly date input: ISO local (2026-12-24T18:00), "HH:mm" (next occurrence),
   * or a relative delay "+30m", "+2h", "+3d".
   */
  parseWhen(input: string, now: Date): Date {
    const s = input.trim();
    const rel = /^\+(\d+)\s*(m|min|h|d|j)$/i.exec(s);
    if (rel) {
      const n = Number(rel[1]);
      const unit = (rel[2] as string).toLowerCase();
      const ms = unit.startsWith('m') ? 60_000 : unit === 'h' ? 3_600_000 : 86_400_000;
      return new Date(now.getTime() + n * ms);
    }
    const hm = /^(\d{1,2})[:h](\d{2})$/.exec(s);
    if (hm) {
      const [h, m] = [Number(hm[1]), Number(hm[2])];
      if (h > 23 || m > 59) throw new UserError(`Heure invalide : ${input}`);
      return this.nextAt(now, h, m);
    }
    return this.parse(s);
  }

  /** Due dates: a bare date (2026-12-31) means the end of that local day; other inputs as parseWhen. */
  parseDue(input: string, now: Date): Date {
    const s = input.trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? this.atLocal(s, 23, 59) : this.parseWhen(s, now);
  }

  formatDate(at: Date): string {
    return this.local(at).setLocale('fr').toFormat('ccc d LLL yyyy');
  }

  format(at: Date): string {
    return this.local(at).setLocale('fr').toFormat("ccc d LLL yyyy 'à' HH:mm");
  }

  startOfLocalDay(at: Date): Date {
    return this.local(at).startOf('day').toJSDate();
  }
}

export const iso = (d: Date): string => d.toISOString();
