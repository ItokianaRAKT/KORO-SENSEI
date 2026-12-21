import { describe, expect, it } from 'vitest';
import { fakeOptions } from '../../../testing/commands.js';
import { createTestKit, OWNER_ID } from '../../../testing/kit.js';
import { handleCommand } from '../handlers.js';

describe('/recherche', () => {
  it('answers with a sourced summary and keeps history', async () => {
    const k = await createTestKit();
    const run = async (sub: string, v = {}) => (await handleCommand('recherche', OWNER_ID, fakeOptions(sub, v), k)).content;
    k.fakeSearch.push([{ title: 'MDN', url: 'https://developer.mozilla.org', content: 'fetch est natif.' }]);
    k.ai.push('fetch est natif dans Node [1].');
    const out = await run('question', { requete: 'fetch dans node' });
    expect(out).toContain('fetch est natif dans Node [1].');
    expect(out).toContain('[1] MDN — https://developer.mozilla.org');
    expect(await run('historique')).toContain('fetch dans node (1 sources)');
  });
});
