import { describe, expect, it } from 'vitest';
import { createTestKit } from '../../testing/kit.js';

const H = 3_600_000;

describe('ReviewService', () => {
  it('measures a week: tasks, commitments, habits, goals and projects', async () => {
    const k = await createTestKit(); // Mon 2026-12-21 08:00
    const goal = await k.goals.create({ title: 'Courir 10 km', horizon: 'short' });
    const a = await k.tasks.create({ title: 'A', goalId: goal.id });
    await k.tasks.create({ title: 'B', goalId: goal.id, dueAt: k.tz.parse('2026-12-21T09:00') });
    await k.tasks.setStatus(a.id, 'done');
    const h = await k.habits.create({ title: 'Lire', frequency: { type: 'daily' } });
    await k.projects.create({ title: 'Roman' });
    k.clock.advance(3 * 24 * H); // Thursday
    await k.habits.log(h.id, '2026-12-21');
    await k.habits.log(h.id, '2026-12-22');
    expect(await k.reviews.stats('week', '2026-12-21')).toEqual({
      tasksDone: 1,
      tasksCreated: 2,
      tasksOverdue: 1,
      commitmentsKept: 0,
      commitmentsLate: 0,
      habits: [{ title: 'Lire', logged: 2 }],
      goals: [{ title: 'Courir 10 km', done: 1, total: 2 }],
      projectsActive: ['Roman'],
      projectsIdle: [],
    });
    expect(k.reviews.periodStart('week', '2026-12-27')).toBe('2026-12-21');
    expect(k.reviews.periodStart('month', '2026-12-27')).toBe('2026-12-01');
  });

  it('sends the weekly review on Sunday 20:00 and recalls the focus of the previous retrospective', async () => {
    const k = await createTestKit('2026-12-27T15:30:00Z'); // Sun 18:30
    await k.reviews.retro('week', '2026-12-14', { wentWell: 'Régulier', toImprove: 'Soirées', nextFocus: 'Finir le chapitre 3' });
    k.ai.push('Tendance stable. Ajuste les soirées.');
    await k.advance(2 * H); // 20:30
    const msg = k.notifier.delivered.find((m) => m.content.startsWith('📊'))!.content;
    expect(msg).toMatch(/^📊 \*\*Bilan de la semaine\*\* — semaine du lun\. 21 déc\. 2026\n\*\*Tâches\*\* : 0 terminée\(s\)/);
    expect(msg).toContain('🎯 Focus annoncé la dernière fois : Finir le chapitre 3');
    expect(msg).toContain('💡 Tendance stable. Ajuste les soirées.');
    expect((await k.reviews.history('week')).map((r) => r.periodStart)).toEqual(['2026-12-21', '2026-12-14']);
  });

  it('sends the monthly review of the previous month on the 1st only', async () => {
    const k = await createTestKit('2026-12-31T05:30:00Z'); // Thu 31 Dec 08:30
    for (let i = 0; i < 26; i++) await k.advance(H); // until Fri 1 Jan 10:30
    const monthly = k.notifier.delivered.filter((m) => m.content.startsWith('📊 **Bilan du mois**'));
    expect(monthly.map((m) => m.content.split('\n')[0])).toEqual(['📊 **Bilan du mois** — décembre 2026']);
  });

  it('keeps the retrospective when the review is regenerated, and refuses an empty one', async () => {
    const k = await createTestKit();
    await k.reviews.retro('month', '2026-12-01', { wentWell: 'x', toImprove: '', nextFocus: 'y' });
    await k.reviews.generate('month', '2026-12-01');
    expect((await k.reviews.get('month', '2026-12-01'))?.retro).toEqual({ wentWell: 'x', toImprove: '', nextFocus: 'y' });
    await expect(k.reviews.retro('month', '2026-12-01', { wentWell: ' ', toImprove: '', nextFocus: '' })).rejects.toThrow(/vide/);
  });
});
