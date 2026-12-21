import { describe, expect, it } from 'vitest';
import { fakeOptions } from '../../../testing/commands.js';
import { createTestKit, OWNER_ID } from '../../../testing/kit.js';
import { handleCommand } from '../handlers.js';

describe('/defis', () => {
  it('generates, accepts, submits and shows stats', async () => {
    const k = await createTestKit();
    const run = async (sub: string, v = {}) => (await handleCommand('defis', OWNER_ID, fakeOptions(sub, v), k)).content;
    expect(await run('stats')).toBe('Aucun défi terminé pour l’instant.');
    k.ai.push(JSON.stringify({ title: 'Lire 30 pages', description: 'Lire et noter 3 idées clés.', difficulty: 2, estimateMin: 40 }));
    const created = await run('nouveau', { categorie: 'lecture' });
    expect(created).toMatch(/\*\*Lire 30 pages\*\* · lecture · ◆◆◇◇◇ · ~40 min/);
    const id = /`(\w{8})`/.exec(created)![1]!;
    expect(await run('accepter', { id })).toBe('💪 Défi accepté : Lire 30 pages');
    expect(await run('liste')).toContain('💪 en cours');
    k.ai.push(JSON.stringify({ score: 75, feedback: 'Bonnes idées.' }));
    expect(await run('soumettre', { id, resultat: '3 idées notées' })).toBe('✅ Réussi — **75/100**\nBonnes idées.');
    expect(await run('stats')).toMatch(/^\*\*1\/1\*\* réussis \(100 %\)/);
  });
});
