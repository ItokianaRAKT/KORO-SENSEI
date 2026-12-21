import { describe, expect, it } from 'vitest';
import { FakeClock } from './clock.js';
import { TimeZone } from './time.js';

const tz = new TimeZone('Indian/Antananarivo'); // UTC+3, no DST

describe('TimeZone', () => {
  it('converts UTC to local wall time regardless of process TZ', () => {
    const at = new Date('2026-12-21T04:00:00Z');
    expect(tz.localHour(at)).toBe(7);
    expect(tz.hourSlot(at)).toBe('2026-12-21T07');
  });

  it('local date rolls over at local midnight, not UTC midnight', () => {
    expect(tz.localDate(new Date('2026-12-21T21:30:00Z'))).toBe('2026-12-22');
  });

  it('atLocal gives the UTC instant of a local time', () => {
    expect(tz.atLocal('2026-12-21', 7).toISOString()).toBe('2026-12-21T04:00:00.000Z');
    expect(tz.atLocal('2026-12-21', 23).toISOString()).toBe('2026-12-21T20:00:00.000Z');
  });

  it('nextAt returns the next occurrence strictly after', () => {
    const at = tz.atLocal('2026-12-21', 7);
    expect(tz.nextAt(at, 7).toISOString()).toBe('2026-12-22T04:00:00.000Z');
    expect(tz.nextAt(at, 22).toISOString()).toBe('2026-12-21T19:00:00.000Z');
  });

  it('parses offset-less input as local time and keeps explicit offsets', () => {
    expect(tz.parse('2026-12-24T18:00').toISOString()).toBe('2026-12-24T15:00:00.000Z');
    expect(tz.parse('2026-12-24T18:00Z').toISOString()).toBe('2026-12-24T18:00:00.000Z');
    expect(() => tz.parse('demain')).toThrow(/Date invalide/);
  });

  it('parseWhen accepts ISO, HH:mm and relative delays', () => {
    const now = new Date('2026-12-21T05:00:00Z'); // 08:00 local
    expect(tz.parseWhen('+30m', now).toISOString()).toBe('2026-12-21T05:30:00.000Z');
    expect(tz.parseWhen('+2h', now).toISOString()).toBe('2026-12-21T07:00:00.000Z');
    expect(tz.parseWhen('+1j', now).toISOString()).toBe('2026-12-22T05:00:00.000Z');
    expect(tz.parseWhen('18:00', now).toISOString()).toBe('2026-12-21T15:00:00.000Z');
    expect(tz.parseWhen('7h30', now).toISOString()).toBe('2026-12-22T04:30:00.000Z');
    expect(tz.parseWhen('2026-12-24T18:00', now).toISOString()).toBe('2026-12-24T15:00:00.000Z');
    expect(() => tz.parseWhen('25:00', now)).toThrow(/invalide/);
  });

  it('parseDue treats a bare date as the end of the local day', () => {
    const now = new Date('2026-12-21T05:00:00Z');
    expect(tz.parseDue('2026-12-31', now).toISOString()).toBe('2026-12-31T20:59:00.000Z');
    expect(tz.parseDue('+2h', now).toISOString()).toBe('2026-12-21T07:00:00.000Z');
  });

  it('handles DST zones correctly', () => {
    const paris = new TimeZone('Europe/Paris');
    expect(paris.atLocal('2026-07-01', 7).toISOString()).toBe('2026-07-01T05:00:00.000Z');
    expect(paris.atLocal('2026-12-01', 7).toISOString()).toBe('2026-12-01T06:00:00.000Z');
  });

  it('FakeClock advances deterministically', () => {
    const c = new FakeClock('2026-12-21T04:00:00Z');
    c.advance(3_600_000);
    expect(tz.localHour(c.now())).toBe(8);
  });
});
