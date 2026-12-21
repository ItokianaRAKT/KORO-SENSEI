import { describe, expect, it } from 'vitest';
import { fakeOptions } from '../../../testing/commands.js';
import { createTestKit, OWNER_ID } from '../../../testing/kit.js';
import { handleCommand } from '../handlers.js';

describe('/bilan', () => {
  it('shows a period, records a retrospective and lists the history', async () => {
    const k = await createTestKit();
    const run = async (sub: string, v = {}) => (await handleCommand('bilan', OWNER_ID, fakeOptions(sub, v), k)).content;
    expect(await run('periode', { periode: 'month' })).toMatch(/^📊 \*\*Bilan du mois\*\* — décembre 2026\n/);
    expect(await run('retro', { periode: 'week', bien: 'Sport 3×', focus: 'Dormir plus tôt' })).toMatch(/Rétrospective enregistrée/);
    expect(await run('historique', { periode: 'week' })).toBe('**2026-12-21** — ✅ Sport 3× · 🔧 — · 🎯 Dormir plus tôt');
    expect(await run('jour')).toMatch(/^🌙 \*\*Bilan du soir\*\*/);
  });
});
