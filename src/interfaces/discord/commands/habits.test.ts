import { describe, expect, it } from 'vitest';
import { fakeOptions } from '../../../testing/commands.js';
import { createTestKit, OWNER_ID } from '../../../testing/kit.js';
import { handleCommand } from '../handlers.js';

describe('/habitudes', () => {
  it('creates, logs, lists, cancels and pauses', async () => {
    const k = await createTestKit();
    const run = async (sub: string, v = {}) => (await handleCommand('habitudes', OWNER_ID, fakeOptions(sub, v), k)).content;
    const created = await run('creer', { titre: 'Sport', frequence: 'weekdays', jours: '1, 3, 5' });
    expect(created).toMatch(/\*\*Sport\*\* \(lun, mer, ven\)/);
    const id = /`(\w{8})`/.exec(created)![1]!;
    expect(await run('fait', { id })).toBe('✅ Sport — série : 1 🔥');
    expect(await run('fait', { id })).toMatch(/déjà noté/);
    expect(await run('liste')).toMatch(/^✅ `\w{8}` \*\*Sport\*\* · lun, mer, ven · série 1 🔥/);
    expect(await run('annuler', { id })).toBe('↩️ Note retirée : Sport');
    expect(await run('creer', { titre: 'x', frequence: 'weekdays' })).toMatch(/Précise les jours/);
    expect(await run('pause', { id })).toMatch(/désactivée/);
    expect(await run('liste')).toBe('Aucune habitude active.');
  });
});
