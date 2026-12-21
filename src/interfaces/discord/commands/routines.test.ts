import { describe, expect, it } from 'vitest';
import { fakeOptions } from '../../../testing/commands.js';
import { createTestKit, OWNER_ID } from '../../../testing/kit.js';
import { handleCommand } from '../handlers.js';

describe('/routines', () => {
  it('shows, configures and previews', async () => {
    const k = await createTestKit();
    const run = async (sub: string, v = {}) => (await handleCommand('routines', OWNER_ID, fakeOptions(sub, v), k)).content;
    expect(await run('voir')).toBe('• Briefing du matin : désactivé\n• Bilan du soir : désactivé'); // disabled by the test kit
    expect(await run('regler', { routine: 'briefing', active: true, heure: 6, minute: 45 })).toBe('Briefing du matin : chaque jour à 06:45.');
    k.ai.push('Focus.');
    expect(await run('maintenant', { routine: 'briefing' })).toMatch(/^☀️ \*\*Briefing du matin\*\* — lun\. 21 déc\. 2026\n\*\*Agenda\*\* : rien de prévu\.\nAucune tâche à échéance aujourd’hui\.\n\n💡 Focus\.$/);
  });
});
