import { describe, expect, it } from 'vitest';
import { createTestKit } from '../../testing/kit.js';

const DAY = 86_400_000;

describe('HabitService', () => {
  it('daily streak counts consecutive days; an unfinished today does not break it', () => {
    const k = createTestKit(); // Mon 2026-12-21 08:00
    const h = k.habits.create({ title: 'Méditer', frequency: { type: 'daily' } });
    for (const d of ['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']) k.habits.log(h.id, d);
    expect(k.habits.status(h.id)).toMatchObject({ streak: 4, doneToday: false, dueToday: true });
    k.habits.log(h.id);
    expect(k.habits.status(h.id).streak).toBe(5);
    k.clock.advance(2 * DAY); // Wed: Tuesday missed
    expect(k.habits.status(h.id).streak).toBe(0);
  });

  it('the local day boundary decides "today", not UTC', () => {
    const k = createTestKit('2026-12-21T21:30:00Z'); // 00:30 local on the 22nd
    const h = k.habits.create({ title: 'x', frequency: { type: 'daily' } });
    k.habits.log(h.id);
    expect(k.db.$client.prepare('select date from habit_logs').get()).toEqual({ date: '2026-12-22' });
  });

  it('weekdays only expects the chosen days', () => {
    const k = createTestKit(); // Monday
    const h = k.habits.create({ title: 'Sport', frequency: { type: 'weekdays', days: [1, 3, 5] } });
    k.habits.log(h.id, '2026-12-18'); // Fri
    k.habits.log(h.id, '2026-12-16'); // Wed
    expect(k.habits.status(h.id)).toMatchObject({ streak: 2, dueToday: true });
    k.clock.advance(DAY); // Tuesday: not due
    expect(k.habits.status(h.id).dueToday).toBe(false);
  });

  it('weekly N times counts whole weeks', () => {
    const k = createTestKit();
    const h = k.habits.create({ title: 'Lire', frequency: { type: 'weekly', times: 2 } });
    for (const d of ['2026-12-08', '2026-12-10', '2026-12-15', '2026-12-19']) k.habits.log(h.id, d);
    expect(k.habits.status(h.id)).toMatchObject({ streak: 2, thisWeek: 0, dueToday: true });
    k.habits.log(h.id); // Mon
    k.clock.advance(DAY);
    k.habits.log(h.id); // Tue: week satisfied
    expect(k.habits.status(h.id)).toMatchObject({ streak: 3, thisWeek: 2 });
    k.clock.advance(DAY); // Wed: nothing more expected this week
    expect(k.habits.status(h.id).dueToday).toBe(false);
  });

  it('rejects double logs, future dates, and reports the 30-day rate', () => {
    const k = createTestKit();
    const h = k.habits.create({ title: 'Eau', frequency: { type: 'daily' } });
    k.habits.log(h.id);
    expect(() => k.habits.log(h.id)).toThrow(/déjà noté/);
    expect(() => k.habits.log(h.id, '2026-12-25')).toThrow(/futur/);
    for (let i = 1; i <= 15; i++) k.habits.log(h.id, k.tz.localDate(new Date(k.clock.now().getTime() - i * DAY)));
    expect(k.habits.status(h.id).rate30).toBe(50);
    k.habits.unlog(h.id);
    expect(k.habits.pendingToday().map((x) => x.title)).toEqual(['Eau']);
  });

  it('the AI logs a habit and gets the streak back', async () => {
    const k = createTestKit();
    const h = k.habits.create({ title: 'Courir', frequency: { type: 'daily' } });
    k.habits.log(h.id, '2026-12-20');
    k.ai.push({ toolCalls: [{ name: 'habit_log', args: { id: h.id.slice(0, 8) } }] }, 'Bien joué !');
    await k.orchestrator.handle('dm', 'j’ai couru');
    expect(JSON.parse(k.ai.requests[1]!.messages.at(-1)!.content)).toEqual({ title: 'Courir', streak: 2 });
  });
});
