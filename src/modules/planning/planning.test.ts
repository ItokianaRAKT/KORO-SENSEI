import { describe, expect, it } from 'vitest';
import { createTestKit } from '../../testing/kit.js';

function setup() {
  const k = createTestKit(); // Mon 2026-12-21 08:00 local
  for (let d = 1; d <= 5; d++) {
    k.planning.addAvailability(d, '09:00', '12:00');
    k.planning.addAvailability(d, '14:00', '16:00');
  }
  return k;
}
const t = (k: ReturnType<typeof createTestKit>, iso: string) => k.tz.local(new Date(iso)).toFormat('HH:mm');

describe('PlanningService', () => {
  it('computes free windows with exceptions', () => {
    const k = setup();
    expect(k.planning.freeWindows('2026-12-21')).toEqual([{ start: 540, end: 720 }, { start: 840, end: 960 }]);
    k.planning.addException({ date: '2026-12-21', kind: 'unavailable', start: '10:00', end: '11:00' });
    k.planning.addException({ date: '2026-12-21', kind: 'available', start: '20:00', end: '21:00' });
    expect(k.planning.freeWindows('2026-12-21')).toEqual([
      { start: 540, end: 600 },
      { start: 660, end: 720 },
      { start: 840, end: 960 },
      { start: 1200, end: 1260 },
    ]);
    k.planning.addException({ date: '2026-12-22', kind: 'unavailable' });
    expect(k.planning.freeWindows('2026-12-22')).toEqual([]);
    expect(k.planning.freeWindows('2026-12-26')).toEqual([]); // Saturday
  });

  it('places overdue then due-soon tasks, flags overload, late finishes and unplaceable tasks', () => {
    const k = setup();
    const due = (s: string) => k.tz.parseDue(s, k.clock.now());
    k.tasks.create({ title: 'Sans date', estimateMin: 60, priority: 'high' });
    k.tasks.create({ title: 'En retard', estimateMin: 90, dueAt: due('2026-12-20') });
    k.tasks.create({ title: 'Avant midi', estimateMin: 120, dueAt: due('2026-12-21T11:00') });
    k.tasks.create({ title: 'Énorme', estimateMin: 400, dueAt: due('2026-12-21') });
    const plan = k.planning.build(['2026-12-21']);
    const blocks = plan.days[0]!.blocks.map((b) => `${t(k, b.start)}-${t(k, b.end)} ${b.title}`);
    // 'Avant midi' (120 min) no longer fits the morning remainder; 'Sans date' (60) does.
    expect(blocks).toEqual(['09:00-10:30 En retard', '14:00-16:00 Avant midi', '10:30-11:30 Sans date']);
    expect(plan.conflicts).toEqual([
      '« En retard » est déjà en retard (échéance dim. 20 déc. 2026 à 23:59).',
      '« Avant midi » finira après son échéance (lun. 21 déc. 2026 à 11:00).',
      'Surcharge le 2026-12-21 : 610 min de travail dû pour 300 min libres.',
      '« Énorme » (échéance lun. 21 déc. 2026 à 23:59) n’a pas de créneau.',
    ]);
    expect(plan.unscheduled.map((u) => `${u.title}: ${u.reason}`)).toEqual(['Énorme: plus longue (400 min) que tout créneau libre']);
  });

  it('does not schedule in the past today and skips parents with open subtasks', () => {
    const k = setup();
    k.clock.set(k.tz.atLocal('2026-12-21', 10, 7));
    const parent = k.tasks.create({ title: 'Parent', estimateMin: 30 });
    k.tasks.create({ title: 'Enfant', estimateMin: 30, parentId: parent.id });
    const blocks = k.planning.build(['2026-12-21']).days[0]!.blocks;
    expect(blocks.map((b) => `${t(k, b.start)} ${b.title}`)).toEqual(['10:10 Enfant']);
  });

  it('weekly plans spread tasks over days and list fixed commitments', () => {
    const k = setup();
    for (let i = 1; i <= 4; i++) k.tasks.create({ title: `T${i}`, estimateMin: 300 - 120 });
    k.commitments.create({ description: 'Réunion', dueAt: k.tz.atLocal('2026-12-23', 15) });
    const p = k.planning.propose('weekly', '2026-12-23');
    expect(p.date).toBe('2026-12-21');
    // 180-min tasks only fit the 3-hour morning window: one per weekday.
    expect(p.content.days.map((d) => d.blocks.length)).toEqual([1, 1, 1, 1, 0, 0, 0]);
    expect(p.content.fixed).toEqual(['mer. 23 déc. 2026 à 15:00 — engagement : Réunion']);
  });

  it('accepting creates block reminders; re-proposing replaces them', async () => {
    const k = setup();
    k.tasks.create({ title: 'Écrire', estimateMin: 60 });
    const p = k.planning.propose('daily', '2026-12-21');
    expect(k.planning.accept(p.id).reminders).toBe(1);
    expect(() => k.planning.accept(p.id)).toThrow(/déjà accepté/);
    expect(k.reminders.forTarget('plan', p.id)).toHaveLength(1);
    const again = k.planning.propose('daily', '2026-12-21');
    expect(again.id).toBe(p.id);
    expect(k.reminders.forTarget('plan', p.id)).toHaveLength(0);
    k.planning.accept(p.id);
    await k.advance(3_600_000);
    expect(k.notifier.delivered[0]?.content).toBe('⏰ **Rappel** : ▶️ Bloc planifié : Écrire (09:00–10:00)');
  });

  it('accept from the AI needs confirmation by default', async () => {
    const k = setup();
    k.tasks.create({ title: 'Lire', estimateMin: 30 });
    k.ai.push({ toolCalls: [{ name: 'plan_propose', args: { kind: 'daily' } }] }, (req) => {
      const id = JSON.parse(req.messages.at(-1)!.content).id as string;
      return { text: '', toolCalls: [{ id: 'a', name: 'plan_accept', args: { id } }], usage: { input: 1, output: 1 }, model: 'f' };
    }, 'À confirmer.');
    const r = await k.orchestrator.handle('dm', 'planifie ma journée et accepte');
    expect(r.confirmations).toHaveLength(1);
    expect(k.reminders.list()).toHaveLength(0);
  });

  it('validates inputs', () => {
    const k = setup();
    expect(() => k.planning.addAvailability(8, '09:00', '10:00')).toThrow(/Jour invalide/);
    expect(() => k.planning.addAvailability(1, '10:00', '09:00')).toThrow(/après le début/);
    expect(() => k.planning.addAvailability(1, '9h', '10:00')).toThrow(/Heure invalide/);
    expect(() => k.planning.addException({ date: '2026-12-21', kind: 'available' })).toThrow(/exige/);
  });
});
