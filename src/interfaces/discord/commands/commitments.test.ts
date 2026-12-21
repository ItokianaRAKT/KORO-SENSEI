import { describe, expect, it } from 'vitest';
import { fakeOptions } from '../../../testing/commands.js';
import { createTestKit, OWNER_ID } from '../../../testing/kit.js';
import { handleCommand } from '../handlers.js';

describe('/engagements', () => {
  it('adds, lists, reschedules and keeps a commitment', async () => {
    const k = await createTestKit();
    const run = async (sub: string, v = {}) => (await handleCommand('engagements', OWNER_ID, fakeOptions(sub, v), k)).content;
    const added = await run('ajouter', { description: 'Envoyer le devis', echeance: '2026-12-23T17:00', envers: 'Client' });
    expect(added).toMatch(/enregistré pour le mer\. 23 déc\. 2026 à 17:00 \(2 rappel\(s\)\)/);
    const id = /`(\w{8})`/.exec(added)![1]!;
    expect(await run('liste')).toContain('Envoyer le devis · envers Client');
    expect(await run('reporter', { id, echeance: '2026-12-24' })).toMatch(/jeu\. 24 déc\. 2026 à 23:59/);
    expect(await run('tenu', { id })).toBe('✅ Engagement tenu : Envoyer le devis');
    expect(await run('liste')).toBe('Aucun engagement ouvert.');
  });
});
