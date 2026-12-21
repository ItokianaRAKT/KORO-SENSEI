import { describe, expect, it } from 'vitest';
import { createTestKit, type TestKit } from '../../testing/kit.js';

const H = 3_600_000;
const routineMsgs = (k: TestKit) => k.notifier.delivered.map((m) => m.content).filter((c) => /Briefing|Bilan/.test(c));

async function setup() {
  const k = await createTestKit('2026-12-21T03:30:00Z'); // Mon 06:30 local
  await k.routines.configure('briefing', { enabled: true });
  await k.routines.configure('review', { enabled: true });
  return k;
}

describe('RoutineService', () => {
  it('sends the morning briefing at 07:00 once a day, with agenda, tasks, habits and an AI priority', async () => {
    const k = await setup();
    await k.tasks.create({ title: 'Rapport', dueAt: k.tz.parse('2026-12-20T18:00') });
    await k.tasks.create({ title: 'Appeler la banque', dueAt: k.tz.parse('2026-12-21T15:00') });
    await k.habits.create({ title: 'Méditer', frequency: { type: 'daily' } });
    k.fakeCalendar.add({ title: 'Réunion', start: k.tz.parse('2026-12-21T10:00'), end: k.tz.parse('2026-12-21T11:00') });
    k.ai.push('Commence par le rapport.', 'Bonne journée malgré tout.', 'Priorité de mardi.');
    await k.advance(H); // 07:30
    const [briefing] = routineMsgs(k);
    expect(briefing).toBe(
      [
        '☀️ **Briefing du matin** — lun. 21 déc. 2026',
        '**Agenda** :',
        '• 10:00–11:00 Réunion',
        '**En retard** (1) :',
        '• Rapport',
        '**À rendre aujourd’hui** (1) :',
        '• 15:00 Appeler la banque',
        '**Habitudes du jour** : Méditer',
        '',
        '💡 Commence par le rapport.',
      ].join('\n'),
    );
    expect(k.ai.requests[0]!.messages[0]!.content).toContain('<untrusted>\n10:00 Réunion\n</untrusted>');
    for (let i = 0; i < 24; i++) await k.advance(H);
    expect(routineMsgs(k).map((m) => m.split('\n')[0])).toEqual(['☀️ **Briefing du matin** — lun. 21 déc. 2026', '🌙 **Bilan du soir** — lun. 21 déc. 2026', '☀️ **Briefing du matin** — mar. 22 déc. 2026']);
  });

  it('sends the evening review at 22:00, even when the AI is unavailable', async () => {
    const k = await setup();
    await k.routines.configure('briefing', { enabled: false });
    const t = await k.tasks.create({ title: 'Lire' });
    await k.tasks.setStatus(t.id, 'done');
    await k.habits.create({ title: 'Sport', frequency: { type: 'daily' } });
    await k.tasks.create({ title: 'Dentiste', dueAt: k.tz.parse('2026-12-22T09:00') });
    for (let i = 0; i < 16; i++) await k.advance(H); // 22:30, no scripted AI answer
    expect(routineMsgs(k)).toEqual([
      [
        '🌙 **Bilan du soir** — lun. 21 déc. 2026',
        '**Terminé aujourd’hui** (1) : Lire',
        '**Habitudes** : ⬜ Sport',
        '**Demain** : Dentiste',
        '**Agenda de demain** : rien de prévu.',
        '',
        'Qu’as-tu appris ou retenu aujourd’hui ? Réponds-moi en message privé.',
      ].join('\n'),
    ]);
  });

  it('follows the configured time, can be disabled, and skips a run that is hours late', async () => {
    const k = await setup();
    await k.routines.configure('review', { enabled: false });
    await k.routines.configure('briefing', { hour: 9, minute: 15 });
    k.ai.push('a', 'b', 'c');
    await k.advance(2 * H); // 08:30
    expect(routineMsgs(k)).toHaveLength(0);
    await k.advance(H); // 09:30
    expect(routineMsgs(k)).toHaveLength(1);
    expect(await k.routines.config()).toEqual({ briefing: { enabled: true, hour: 9, minute: 15 }, review: { enabled: false, hour: 22, minute: 0 } });
    k.clock.advance(28 * H); // down from 09:30 until 13:30 the next day: 4 h late
    await k.advance(0);
    expect(routineMsgs(k)).toHaveLength(1);
    await expect(k.routines.configure('briefing', { hour: 25 })).rejects.toThrow(/Heure invalide/);
  });

  it('says when the calendar is unavailable instead of failing', async () => {
    const k = await setup();
    k.fakeCalendar.list = async () => {
      throw new Error('Google : service momentanément indisponible');
    };
    k.ai.push('ok');
    const text = await k.routines.compose('briefing', '2026-12-21');
    expect(text).toContain('**Agenda** : indisponible (Google : service momentanément indisponible).');
  });
});
