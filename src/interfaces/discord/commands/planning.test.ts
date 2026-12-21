import { describe, expect, it } from 'vitest';
import { fakeOptions } from '../../../testing/commands.js';
import { createTestKit, OWNER_ID } from '../../../testing/kit.js';
import { handleCommand } from '../handlers.js';

describe('/planning', () => {
  it('configures availability, proposes and accepts a day plan', async () => {
    const k = await createTestKit();
    const run = async (sub: string, v = {}) => (await handleCommand('planning', OWNER_ID, fakeOptions(sub, v), k)).content;
    expect(await run('jour')).toMatch(/Aucune disponibilité/);
    expect(await run('dispo-ajouter', { jour: 1, debut: '09:00', fin: '11:00' })).toBe('Créneau ajouté.');
    expect(await run('dispos')).toBe('lundi 09:00–11:00');
    await k.tasks.create({ title: 'Réviser', estimateMin: 45 });
    const plan = await run('jour');
    expect(plan).toContain('09:00–09:45 Réviser');
    const id = /`(\w{8})`/.exec(plan)![1]!;
    expect(await run('accepter', { id })).toBe('✅ Plan accepté : 1 rappel(s) programmé(s).');
    expect(await run('indispo', { date: '2026-12-22' })).toBe('Indisponibilité enregistrée.');
    expect(await run('dispo-vider', { jour: 1 })).toBe('1 créneau(x) retiré(s).');
  });
});
