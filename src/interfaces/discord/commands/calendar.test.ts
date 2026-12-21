import { describe, expect, it } from 'vitest';
import { fakeOptions } from '../../../testing/commands.js';
import { createTestKit, OWNER_ID, type TestKit } from '../../../testing/kit.js';
import { handleCommand } from '../handlers.js';

const at = (k: TestKit, hm: string) => k.tz.parse(`2026-12-21T${hm}`);

describe('/agenda', () => {
  it('/agenda shows, adds, moves and deletes', async () => {
    const k = await createTestKit();
    const run = async (sub: string, v = {}) => (await handleCommand('agenda', OWNER_ID, fakeOptions(sub, v), k)).content;
    expect(await run('voir')).toBe('Aucun événement.');
    k.fakeCalendar.add({ title: 'Réunion', start: at(k, '10:00'), end: at(k, '11:00'), location: 'Salle 2' });
    expect(await run('ajouter', { titre: 'Appel', debut: '2026-12-21T10:30', fin: '2026-12-21T11:00' })).toMatch(/📅 Ajouté : .* Appel \(`evt00002`\)\n⚠️ Chevauche :\n• .* Réunion/);
    expect(await run('deplacer', { id: 'evt00002', debut: '2026-12-21T16:00' })).toMatch(/Déplacé : Appel → lun\. 21 déc\. 2026 à 16:00/);
    expect(await run('voir')).toBe('**lun. 21 déc. 2026**\n`evt00001` 10:00–11:00 Réunion · Salle 2\n`evt00002` 16:00–16:30 Appel');
    expect(await run('supprimer', { id: 'evt00001' })).toBe('🗑️ Supprimé : Réunion');
  });
});
