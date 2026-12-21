import { describe, expect, it } from 'vitest';
import { fakeOptions } from '../../../testing/commands.js';
import { createTestKit, OWNER_ID } from '../../../testing/kit.js';
import { handleCommand } from '../handlers.js';

describe('/integrations', () => {
  it('shows state, connects and disconnects Google', async () => {
    const k = await createTestKit(undefined, { GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 's', ENCRYPTION_KEY: Buffer.alloc(32, 3).toString('base64') });
    const run = async (sub: string, v = {}) => (await handleCommand('integrations', OWNER_ID, fakeOptions(sub, v), k)).content;
    expect(await run('etat')).toMatch(/Google Agenda \/ Tasks\*\* : ⚪ non connecté[\s\S]*Notion\*\* : ⚪ non configuré/);
    const reply = await run('connecter-google');
    const state = new URL(/https:\S+/.exec(reply)![0]).searchParams.get('state');
    k.fakeFetch.push({ json: { access_token: 'a', expires_in: 3600, refresh_token: 'r', scope: 'https://www.googleapis.com/auth/tasks' } });
    expect(await run('code', { adresse: `http://127.0.0.1:53682/?state=${state}&code=x` })).toMatch(/✅ Google connecté\. ⚠️ autorisations non accordées : .*calendar\.events/);
    expect(await run('etat')).toMatch(/🟢 connecté depuis/);
    await k.tasks.create({ title: 'Exportée' });
    expect(await run('synchroniser')).toMatch(/🔄 Google Tasks synchronisé .* 0 importée\(s\), 0 mise\(s\) à jour depuis Google, 1 envoyée\(s\)/);
    k.fakeFetch.push({ json: {} });
    expect(await run('deconnecter-google')).toBe('🔌 Google déconnecté et accès révoqué.');
    expect(await run('deconnecter-google')).toBe('Google n’est pas connecté.');
  });
});
