import { describe, expect, it } from 'vitest';
import { fakeOptions } from '../../../testing/commands.js';
import { createTestKit, OWNER_ID } from '../../../testing/kit.js';
import { handleCommand } from '../handlers.js';

describe('/rappels', () => {
  it('adds, lists, pauses and deletes by short id', async () => {
    const k = await createTestKit();
    const run = async (sub: string, v = {}) => (await handleCommand('rappels', OWNER_ID, fakeOptions(sub, v), k)).content;
    const created = await run('ajouter', { quand: '+2h', message: 'Boire', repetition: 'daily' });
    expect(created).toMatch(/Rappel `[0-9a-f]{8}` créé pour le lun\. 21 déc\. 2026 à 10:00 \(chaque jour\)/);
    const id = /`([0-9a-f]{8})`/.exec(created)![1]!;
    expect(await run('liste')).toContain(`\`${id}\` · lun. 21 déc. 2026 à 10:00 🔁 · Boire`);
    expect(await run('pause', { id })).toMatch(/en pause/);
    expect(await run('liste')).toContain('⏸️ en pause');
    expect(await run('supprimer', { id })).toMatch(/supprimé/);
    expect(await run('liste')).toBe('Aucun rappel actif.');
    expect(await run('ajouter', { quand: 'demain', message: 'x' })).toMatch(/^Date invalide/);
    expect((await k.audit.recent(1))[0]).toMatchObject({ actor: 'user', action: '/rappels ajouter', result: 'error' });
  });
});
