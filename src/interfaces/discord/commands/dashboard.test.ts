import { describe, expect, it } from 'vitest';
import { fakeOptions } from '../../../testing/commands.js';
import { createTestKit, OWNER_ID } from '../../../testing/kit.js';
import { handleCommand } from '../handlers.js';

describe('/dashboard', () => {
  it('aggregates the day, goals, projects, AI usage, integrations and health', async () => {
    const k = await createTestKit(); // Mon 08:00
    const goal = await k.goals.create({ title: 'Lire 12 livres', horizon: 'long' });
    const t = await k.tasks.create({ title: 'Livre 1', goalId: goal.id });
    await k.tasks.create({ title: 'Livre 2', goalId: goal.id, dueAt: k.tz.parse('2026-12-21T07:00') });
    await k.tasks.setStatus(t.id, 'done');
    await k.tasks.create({ title: 'Courses', dueAt: k.tz.parse('2026-12-21T18:00') });
    const h = await k.habits.create({ title: 'Méditer', frequency: { type: 'daily' } });
    await k.habits.log(h.id);
    await k.habits.create({ title: 'Sport', frequency: { type: 'daily' } });
    await k.reminders.create({ message: 'Appeler maman', at: k.tz.parse('2026-12-21T19:00') });
    k.fakeCalendar.add({ title: 'Réunion', start: k.tz.parse('2026-12-21T10:00'), end: k.tz.parse('2026-12-21T11:00') });
    await k.autonomy.pauseInitiatives();
    const text = (await handleCommand('dashboard', OWNER_ID, fakeOptions(), k)).content;
    expect(text).toBe(
      [
        '📋 **Tableau de bord**',
        '',
        '**Aujourd’hui**',
        '• Tâches : 1 en retard · 1 à rendre',
        '• Habitudes : 1/2',
        '• Prochain rappel : lun. 21 déc. 2026 à 19:00 — Appeler maman',
        '• Prochain événement : lun. 21 déc. 2026 à 10:00 Réunion',
        '',
        '**Objectifs**',
        '• ▰▰▰▰▰▱▱▱▱▱ 50 % Lire 12 livres',
        '',
        '**Projets** : 0 actif(s)',
        '**IA aujourd’hui** : 0 appel(s), 0 jetons · reste illimité',
        '',
        '**Système**',
        '• Initiatives : ⏸️ suspendues',
        '• Google : ⚪ non configuré · Notion : ⚪',
        '• Dernier cycle de surveillance : aucun',
        '• Jobs : ✅ aucun échec',
      ].join('\n'),
    );
  });
});

describe('DashboardService', () => {
  it('reports an unavailable calendar and failing jobs instead of failing', async () => {
    const k = await createTestKit();
    k.fakeCalendar.list = async () => {
      throw new Error('Google : service momentanément indisponible');
    };
    k.scheduler.register('probe.fail', () => {
      throw new Error('boom');
    });
    await k.scheduler.schedule({ type: 'probe.fail', runAt: k.clock.now(), maxAttempts: 1 });
    await k.advance(0);
    const d = await k.dashboard.build();
    expect(d.today.nextEvent).toEqual({ error: 'Google : service momentanément indisponible' });
    expect([d.system.failedJobs, d.system.errors24h]).toEqual([1, 1]);
  });
});
