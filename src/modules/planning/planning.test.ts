import { describe, expect, it } from 'vitest';
import { createTestKit, type TestKit } from '../../testing/kit.js';

async function setup() {
  const k = await createTestKit(); // Mon 2026-12-21 08:00 local
  for (let d = 1; d <= 5; d++) {
    await k.planning.addAvailability(d, '09:00', '12:00');
    await k.planning.addAvailability(d, '14:00', '16:00');
  }
  return k;
}
const t = (k: TestKit, iso: string) => k.tz.local(new Date(iso)).toFormat('HH:mm');

describe('PlanningService', () => {
  it('computes free windows with exceptions', async () => {
    const k = await setup();
    expect(await k.planning.freeWindows('2026-12-21')).toEqual([{ start: 540, end: 720 }, { start: 840, end: 960 }]);
    await k.planning.addException({ date: '2026-12-21', kind: 'unavailable', start: '10:00', end: '11:00' });
    await k.planning.addException({ date: '2026-12-21', kind: 'available', start: '20:00', end: '21:00' });
    expect(await k.planning.freeWindows('2026-12-21')).toEqual([
      { start: 540, end: 600 },
      { start: 660, end: 720 },
      { start: 840, end: 960 },
      { start: 1200, end: 1260 },
    ]);
    await k.planning.addException({ date: '2026-12-22', kind: 'unavailable' });
    expect(await k.planning.freeWindows('2026-12-22')).toEqual([]);
    expect(await k.planning.freeWindows('2026-12-26')).toEqual([]); // Saturday
  });

  it('places overdue then due-soon tasks, flags overload, late finishes and unplaceable tasks', async () => {
    const k = await setup();
    const due = (s: string) => k.tz.parseDue(s, k.clock.now());
    await k.tasks.create({ title: 'Sans date', estimateMin: 60, priority: 'high' });
    await k.tasks.create({ title: 'En retard', estimateMin: 90, dueAt: due('2026-12-20') });
    await k.tasks.create({ title: 'Avant midi', estimateMin: 120, dueAt: due('2026-12-21T11:00') });
    await k.tasks.create({ title: 'Énorme', estimateMin: 400, dueAt: due('2026-12-21') });
    const plan = await k.planning.build(['2026-12-21']);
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

  it('does not schedule in the past today and skips parents with open subtasks', async () => {
    const k = await setup();
    k.clock.set(k.tz.atLocal('2026-12-21', 10, 7));
    const parent = await k.tasks.create({ title: 'Parent', estimateMin: 30 });
    await k.tasks.create({ title: 'Enfant', estimateMin: 30, parentId: parent.id });
    const blocks = (await k.planning.build(['2026-12-21'])).days[0]!.blocks;
    expect(blocks.map((b) => `${t(k, b.start)} ${b.title}`)).toEqual(['10:10 Enfant']);
  });

  it('weekly plans spread tasks over days and list fixed commitments', async () => {
    const k = await setup();
    for (let i = 1; i <= 4; i++) await k.tasks.create({ title: `T${i}`, estimateMin: 300 - 120 });
    await k.commitments.create({ description: 'Réunion', dueAt: k.tz.atLocal('2026-12-23', 15) });
    const p = await k.planning.propose('weekly', '2026-12-23');
    expect(p.date).toBe('2026-12-21');
    // 180-min tasks only fit the 3-hour morning window: one per weekday.
    expect(p.content.days.map((d) => d.blocks.length)).toEqual([1, 1, 1, 1, 0, 0, 0]);
    expect(p.content.fixed).toEqual(['mer. 23 déc. 2026 à 15:00 — engagement : Réunion']);
  });

  it('accepting creates block reminders; re-proposing replaces them', async () => {
    const k = await setup();
    await k.tasks.create({ title: 'Écrire', estimateMin: 60 });
    const p = await k.planning.propose('daily', '2026-12-21');
    expect((await k.planning.accept(p.id)).reminders).toBe(1);
    await expect(k.planning.accept(p.id)).rejects.toThrow(/déjà accepté/);
    expect(await k.reminders.forTarget('plan', p.id)).toHaveLength(1);
    const again = await k.planning.propose('daily', '2026-12-21');
    expect(again.id).toBe(p.id);
    expect(await k.reminders.forTarget('plan', p.id)).toHaveLength(0);
    await k.planning.accept(p.id);
    await k.advance(3_600_000);
    expect(k.notifier.delivered[0]?.content).toBe('⏰ **Rappel** : ▶️ Bloc planifié : Écrire (09:00–10:00)');
  });

  it('accept from the AI needs confirmation by default', async () => {
    const k = await setup();
    await k.tasks.create({ title: 'Lire', estimateMin: 30 });
    k.ai.push({ toolCalls: [{ name: 'plan_propose', args: { kind: 'daily' } }] }, (req) => {
      const id = JSON.parse(req.messages.at(-1)!.content).id as string;
      return { text: '', toolCalls: [{ id: 'a', name: 'plan_accept', args: { id } }], usage: { input: 1, output: 1 }, model: 'f' };
    }, 'À confirmer.');
    const r = await k.orchestrator.handle('dm', 'planifie ma journée et accepte');
    expect(r.confirmations).toHaveLength(1);
    expect(await k.reminders.list()).toHaveLength(0);
  });

  it('validates inputs', async () => {
    const k = await setup();
    await expect(k.planning.addAvailability(8, '09:00', '10:00')).rejects.toThrow(/Jour invalide/);
    await expect(k.planning.addAvailability(1, '10:00', '09:00')).rejects.toThrow(/après le début/);
    await expect(k.planning.addAvailability(1, '9h', '10:00')).rejects.toThrow(/Heure invalide/);
    await expect(k.planning.addException({ date: '2026-12-21', kind: 'available' })).rejects.toThrow(/exige/);
  });
});
