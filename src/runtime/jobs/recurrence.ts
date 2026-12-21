import { z } from 'zod';
import type { TimeZone } from '../../core/time.js';

const hour = z.number().int().min(0).max(23);
const minute = z.number().int().min(0).max(59);

/** Recurrences are expressed in the owner's wall-clock time, never in UTC offsets. */
export const recurrenceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('daily'), hour, minute }),
  z.object({ kind: z.literal('weekly'), weekdays: z.array(z.number().int().min(1).max(7)).min(1), hour, minute }),
  /** Every hour at `minute`, for local hours fromHour..toHour inclusive. */
  z.object({ kind: z.literal('hourly'), fromHour: hour, toHour: hour, minute }),
  z.object({ kind: z.literal('interval'), minutes: z.number().int().min(1) }),
]);

export type Recurrence = z.infer<typeof recurrenceSchema>;

/** Next occurrence strictly after `after`. */
export function nextOccurrence(r: Recurrence, after: Date, tz: TimeZone): Date {
  if (r.kind === 'interval') return new Date(after.getTime() + r.minutes * 60_000);
  const start = tz.local(after);
  // 8 days of hourly candidates covers every daily/weekly/hourly rule.
  for (let h = 0; h <= 24 * 8; h++) {
    const c = start.plus({ hours: h }).set({ minute: r.minute, second: 0, millisecond: 0 });
    if (c.toMillis() <= after.getTime()) continue;
    const ok =
      r.kind === 'hourly' ? c.hour >= r.fromHour && c.hour <= r.toHour
      : r.kind === 'daily' ? c.hour === r.hour
      : c.hour === r.hour && r.weekdays.includes(c.weekday);
    if (ok) return c.toJSDate();
  }
  throw new Error(`No occurrence found for ${JSON.stringify(r)}`);
}
