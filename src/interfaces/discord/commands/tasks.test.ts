import { describe, expect, it } from 'vitest';
import { fakeOptions } from '../../../testing/commands.js';
import { createTestKit, OWNER_ID } from '../../../testing/kit.js';
import { handleCommand } from '../handlers.js';

describe('/taches and /objectifs', () => {
  it('manages goals and tasks end to end', async () => {
    const k = await createTestKit(); // lun. 21 déc. 08:00
    const run = async (cmd: string, sub: string, v = {}) => (await handleCommand(cmd, OWNER_ID, fakeOptions(sub, v), k)).content;
    const goal = await run('objectifs', 'creer', { titre: 'Lire 12 livres', horizon: 'long', echeance: '2027-12-31' });
    const gid = /`(\w{8})`/.exec(goal)![1]!;
    const t1 = await run('taches', 'ajouter', { titre: 'Lire 50 pages', echeance: '18:00', priorite: 'high', estimation: 45, objectif: gid });
    expect(t1).toMatch(/🔴 Lire 50 pages · lun\. 21 déc\. 2026 à 18:00 · 45 min/);
    await run('taches', 'ajouter', { titre: 'Ranger', echeance: '2026-12-20' });
    expect(await run('taches', 'liste', { filtre: 'late' })).toMatch(/Ranger .*⚠️ en retard/);
    expect(await run('taches', 'liste', { filtre: 'today' })).toContain('Lire 50 pages');
    const tid = /`(\w{8})`/.exec(t1)![1]!;
    expect(await run('taches', 'commencer', { id: tid })).toBe('▶️ En cours : Lire 50 pages');
    expect(await run('taches', 'faite', { id: tid })).toBe('✅ Faite : Lire 50 pages');
    expect(await run('objectifs', 'liste')).toContain('tâches 1/1');
    expect(await run('objectifs', 'statut', { id: gid, statut: 'achieved' })).toBe('🎯 **Lire 12 livres** : atteint.');
  });
});
