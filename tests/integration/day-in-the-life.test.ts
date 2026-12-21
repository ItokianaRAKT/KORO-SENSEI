import { describe, expect, it } from 'vitest';
import { handleDm } from '../../src/interfaces/discord/dm.js';
import { confirmId } from '../../src/interfaces/discord/format.js';
import { handleButton, handleCommand } from '../../src/interfaces/discord/handlers.js';
import { monitorCycles } from '../../src/runtime/monitoring/schema.js';
import { fakeOptions } from '../../src/testing/commands.js';
import { createTestKit, OWNER_ID, type TestKit } from '../../src/testing/kit.js';

const H = 3_600_000;
let n = 0;
const dm = (content: string) => ({ id: `e2e-${++n}`, authorId: OWNER_ID, authorIsBot: false, isDm: true, content });
const enableRoutines = async (k: TestKit) => {
  await k.routines.configure('briefing', { enabled: true });
  await k.routines.configure('review', { enabled: true });
};

/**
 * A whole day through the real composition root: DM with the AI (tools, confirmation button), routines,
 * hourly monitoring, reminders, Google Calendar (fake port) and a process restart on the same database at noon.
 */
describe('a day with Kuro-sensei', () => {
  it('runs end to end across a restart without losing or duplicating anything', async () => {
    const morning = await createTestKit('2026-12-21T03:30:00Z'); // Mon 06:30 local
    await enableRoutines(morning);

    // 06:30 — the owner asks for a reminder and a task; the AI uses its tools, then proposes an event (confirmation).
    morning.ai.push(
      { toolCalls: [{ name: 'reminder_create', args: { message: 'Appeler maman', at: '2026-12-21T19:00' } }, { name: 'task_create', args: { title: 'Rapport', due: '2026-12-21T18:00', priority: 'high' } }] },
      { toolCalls: [{ name: 'calendar_create', args: { title: 'Bloc rapport', start: '2026-12-21T14:00', end: '2026-12-21T16:00' } }] },
      'C’est noté : rappel à 19 h, tâche Rapport pour 18 h, et je te propose un bloc de 14 h à 16 h.',
    );
    const reply = (await handleDm(dm('Rappelle-moi d’appeler maman à 19h, ajoute le rapport pour 18h et bloque-moi du temps'), morning))!;
    expect(reply.content).toMatch(/C’est noté/);
    expect(reply.confirmations).toHaveLength(1);
    expect(morning.fakeCalendar.events).toHaveLength(0); // nothing written before the owner confirms
    expect((await handleButton(confirmId(reply.confirmations![0]!.id, true), OWNER_ID, morning))!.content).toMatch(/^Fait/);
    expect(morning.fakeCalendar.events.map((e) => e.title)).toEqual(['Bloc rapport']);

    // 07:00 briefing (with the AI line), then hourly cycles until noon.
    morning.ai.push('Priorité : le rapport, dans ton bloc de 14 h.');
    for (let i = 0; i < 5; i++) await morning.advance(H); // 11:30
    const briefing = morning.notifier.delivered.find((m) => m.content.startsWith('☀️'))!.content;
    expect(briefing).toContain('• 14:00–16:00 Bloc rapport');
    expect(briefing).toContain('• 18:00 Rapport');
    expect(briefing).toContain('💡 Priorité : le rapport');

    // Noon: the process dies (no clean shutdown). A new process starts on the same database.
    const afternoon = await createTestKit('2026-12-21T09:00:00Z', {}, morning.db); // 12:00
    await enableRoutines(afternoon);
    afternoon.ai.push(...Array.from({ length: 10 }, () => 'Conseil.'));
    await afternoon.advance(0); // the scheduler runs what is due as soon as the process starts
    for (let i = 0; i < 11; i++) await afternoon.advance(H); // 23:00

    const all = [...morning.notifier.delivered, ...afternoon.notifier.delivered].map((m) => m.content);
    expect(all.filter((c) => c.startsWith('⏰ **Rappel** : Appeler maman'))).toHaveLength(1);
    expect(all.filter((c) => c.startsWith('☀️'))).toHaveLength(1);
    expect(all.filter((c) => c.startsWith('🌙'))).toHaveLength(1);
    expect(all.some((c) => c.includes('Tâche en retard : Rapport'))).toBe(true); // detected after 18:00
    const slots = (await afternoon.db.select().from(monitorCycles)).map((c) => c.slot.slice(11)).sort();
    expect(slots).toEqual(['07', '08', '09', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20', '21', '22', '23']);

    // Evening: the owner checks the day.
    const dash = (await handleCommand('dashboard', OWNER_ID, fakeOptions(), afternoon)).content;
    expect(dash).toContain('• Tâches : 1 en retard · 0 à rendre');
    expect(dash).toContain('• Jobs : ✅ aucun échec');
  });
});
