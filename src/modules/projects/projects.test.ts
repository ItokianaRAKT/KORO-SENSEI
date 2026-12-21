import { describe, expect, it } from 'vitest';
import { createTestKit } from '../../testing/kit.js';

describe('ProjectService', () => {
  it('tracks steps, progress, notes and history', async () => {
    const k = await createTestKit();
    const p = await k.projects.create({ title: 'Portfolio', priority: 'high' });
    await k.projects.addStep(p.id, 'Maquette');
    await k.projects.addStep(p.id, 'Intégration');
    k.clock.advance(86_400_000);
    await k.projects.completeStep(p.id, 1);
    await k.projects.addNote(p.id, 'Utiliser Astro');
    const d = await k.projects.details(p.id.slice(0, 8));
    expect(d.progress).toBe(50);
    expect(d.notes.map((n) => n.content)).toEqual(['Utiliser Astro']);
    expect(d.events.map((e) => e.type)).toEqual(['note', 'step_done', 'step_added', 'step_added', 'created']);
    expect(d.lastActivityAt).toBe(k.clock.now().toISOString());
    await expect(k.projects.completeStep(p.id, 1)).rejects.toThrow(/déjà terminée/);
    await expect(k.projects.completeStep(p.id, 9)).rejects.toThrow(/introuvable/);
  });

  it('updates fields, records only real changes, and filters by status', async () => {
    const k = await createTestKit();
    const a = await k.projects.create({ title: 'A', priority: 'low' });
    const b = await k.projects.create({ title: 'B', priority: 'high' });
    await k.projects.update(a.id, { title: 'A', priority: 'low' });
    expect((await k.projects.details(a.id)).events).toHaveLength(1);
    await k.projects.update(a.id, { status: 'paused', dueAt: k.tz.parseDue('2027-01-31', k.clock.now()) });
    expect((await k.projects.details(a.id)).events[0]).toMatchObject({ type: 'status' });
    expect((await k.projects.list()).map((p) => p.title)).toEqual(['B', 'A']);
    await k.projects.update(b.id, { status: 'done' });
    expect((await k.projects.list(['done'])).map((p) => p.title)).toEqual(['B']);
    await expect(k.projects.create({ title: '' })).rejects.toThrow(/requis/);
  });

  it('the AI can create a project with steps and read it back', async () => {
    const k = await createTestKit();
    k.ai.push(
      { toolCalls: [{ name: 'project_create', args: { title: 'Blog', due: '2027-02-28', steps: ['Choisir un thème', 'Écrire 3 articles'] } }] },
      (req) => {
        const id = JSON.parse(req.messages.at(-1)!.content).id as string;
        return { text: '', toolCalls: [{ id: 'c', name: 'project_get', args: { id } }], usage: { input: 1, output: 1 }, model: 'fake' };
      },
      'Projet créé.',
    );
    await k.orchestrator.handle('dm', 'crée un projet blog');
    const got = JSON.parse(k.ai.requests[2]!.messages.at(-1)!.content);
    expect(got).toMatchObject({ title: 'Blog', progress: '0%', due: 'dim. 28 févr. 2027', steps: ['1. [ ] Choisir un thème', '2. [ ] Écrire 3 articles'] });
  });
});
