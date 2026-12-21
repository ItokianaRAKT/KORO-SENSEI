import { describe, expect, it } from 'vitest';
import { fakeOptions } from '../../../testing/commands.js';
import { createTestKit, OWNER_ID } from '../../../testing/kit.js';
import { handleCommand } from '../handlers.js';

describe('/autonomie', () => {
  it('shows levels, changes one (effective at once), resets it, pauses and resumes initiatives', async () => {
    const k = await createTestKit();
    const run = async (sub: string, v = {}) => (await handleCommand('autonomie', OWNER_ID, fakeOptions(sub, v), k)).content;
    const view = await run('voir');
    expect(view).toMatch(/^\*\*Initiatives\*\* : ▶️ actives\n/);
    expect(view).toContain('🟡 `calendar.write` confirm');
    expect(await run('niveau', { capacite: 'calendar.write', niveau: 'auto' })).toBe('🔐 calendar.write → auto');
    const created = await k.tools.execute({ id: '1', name: 'calendar_create', args: { title: 'Sport', start: '2026-12-21T18:00', end: '2026-12-21T19:00' } });
    expect(created.content).toContain('Sport');
    expect(k.fakeCalendar.events).toHaveLength(1);
    expect(await run('voir')).toContain('🟢 `calendar.write` auto (modifié)');
    expect(await run('defaut', { capacite: 'calendar.write' })).toBe('🔐 calendar.write → niveau par défaut (confirm)');
    expect(await run('niveau', { capacite: 'tout', niveau: 'auto' })).toMatch(/Capacité inconnue : tout/);
    expect(await run('pause', { heures: 2 })).toMatch(/Initiatives suspendues jusqu’au lun\. 21 déc\. 2026 à 10:00/);
    expect(await run('voir')).toMatch(/⏸️ suspendues jusqu’au/);
    expect(await run('reprendre')).toBe('▶️ Initiatives reprises.');
  });
});
