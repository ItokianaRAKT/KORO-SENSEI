import { describe, expect, it } from 'vitest';
import { fakeOptions } from '../../../testing/commands.js';
import { createTestKit, OWNER_ID } from '../../../testing/kit.js';
import { handleCommand } from '../handlers.js';

describe('/apprentissage', () => {
  it('creates a path, shows a step, quizzes and evaluates', async () => {
    const k = await createTestKit();
    const run = async (sub: string, v = {}) => (await handleCommand('apprentissage', OWNER_ID, fakeOptions(sub, v), k)).content;
    k.ai.push(
      JSON.stringify({ modules: [{ title: 'Bases', steps: [{ title: 'Variables', content: 'let, const et portée.' }] }, { title: 'Fonctions', steps: [{ title: 'Fléchées', content: 'Syntaxe et this lexical.' }] }] }),
    );
    const created = await run('nouveau', { sujet: 'JavaScript', objectif: 'Projet web', niveau: 'beginner' });
    expect(created).toMatch(/\*\*JavaScript\*\* \(2 étapes\)/);
    const id = /`(\w{8})`/.exec(created)![1]!;
    expect(await run('etape', { id })).toContain('**1.1 Variables**');
    expect(await run('voir', { id })).toContain('**2. Fonctions**');
    k.ai.push(JSON.stringify({ question: 'Différence entre let et const ?' }));
    const quiz = await run('quiz', { id });
    const qid = /`(\w{8})`/.exec(quiz)![1]!;
    k.ai.push(JSON.stringify({ score: 55, feedback: 'Partiel.', gaps: [{ topic: 'Réaffectation', severity: 1 }] }));
    expect(await run('repondre', { question: qid, reponse: 'const est constant' })).toBe('Note : **55/100**\nPartiel.\nÀ revoir : Réaffectation (révision demain).');
    expect(await run('valider', { id })).toBe('✅ Variables. Suivante : Fléchées');
    expect(await run('liste')).toContain('1/2 étapes');
    expect(await run('revisions')).toBe('Aucune révision due.');
  });
});
