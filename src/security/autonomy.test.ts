import { describe, expect, it } from 'vitest';
import { createTestKit } from '../testing/kit.js';
import { monitorCycles } from '../runtime/monitoring/schema.js';

const H = 3_600_000;

describe('AutonomyService', () => {
  it('a pause stops monitoring and routines but not reminders; it ends by itself or on resume', async () => {
    const k = await createTestKit('2026-12-21T03:30:00Z'); // 06:30
    await k.routines.configure('briefing', { enabled: true });
    await k.autonomy.pauseInitiatives(new Date(k.clock.now().getTime() + 3 * H)); // until 09:30
    await k.reminders.create({ message: 'Eau', at: k.tz.parse('2026-12-21T08:00') });
    for (let i = 0; i < 4; i++) await k.advance(H); // 10:30
    const slots = (await k.db.select().from(monitorCycles)).map((c) => c.slot.slice(11));
    expect(slots).toEqual(['09', '10']); // 07 and 08 suspended; the 09:00 cycle runs at 09:30, when the pause ends
    expect(k.notifier.delivered.map((m) => m.content.split('\n')[0])).toEqual(['⏰ **Rappel** : Eau']); // no briefing at 07:00
    expect(await k.autonomy.initiativesPausedUntil()).toBeNull();

    await k.autonomy.pauseInitiatives();
    expect(await k.autonomy.initiativesPausedUntil()).toBe('indefinite');
    await k.advance(H);
    expect(await k.db.select().from(monitorCycles)).toHaveLength(2);
    await k.autonomy.resumeInitiatives();
    await k.advance(H);
    expect(await k.db.select().from(monitorCycles)).toHaveLength(3);
    expect((await k.audit.recent()).map((a) => a.action).slice(0, 3)).toEqual(['initiatives_resume', 'initiatives_pause', 'initiatives_pause']);
  });

  it('the AI can pause its initiatives on its own but resuming needs the owner', async () => {
    const k = await createTestKit();
    await k.tools.execute({ id: '1', name: 'initiatives_pause', args: { hours: 2 } });
    expect(await k.autonomy.initiativesActive()).toBe(false);
    const resume = await k.tools.execute({ id: '2', name: 'initiatives_resume', args: {} });
    expect(resume.content).toMatch(/confirm/i);
    expect(await k.autonomy.initiativesActive()).toBe(false);
  });
});
