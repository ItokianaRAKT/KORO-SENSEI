import { describe, expect, it } from 'vitest';
import { createTestKit } from '../../testing/kit.js';

describe('tasks and goals', () => {
  it('subtasks inherit links and block parent completion until closed', async () => {
    const k = await createTestKit();
    const p = await k.projects.create({ title: 'Déménagement' });
    const g = await k.goals.create({ title: 'Être installé', horizon: 'short' });
    const parent = await k.tasks.create({ title: 'Cartons', projectId: p.id, goalId: g.id, priority: 'high' });
    const child = await k.tasks.create({ title: 'Acheter du scotch', parentId: parent.id.slice(0, 8) });
    expect(child).toMatchObject({ projectId: p.id, goalId: g.id, priority: 'high', parentId: parent.id });
    await expect(k.tasks.setStatus(parent.id, 'done')).rejects.toThrow(/sous-tâche.*Acheter du scotch/);
    await k.tasks.setStatus(child.id, 'done');
    expect((await k.tasks.setStatus(parent.id, 'done')).doneAt).toBe(k.clock.now().toISOString());
    expect(await k.tasks.goalProgress(g.id)).toEqual({ done: 2, total: 2 });
    expect((await k.projects.details(p.id)).events.map((e) => e.type)).toContain('task_done');
  });

  it('lists open tasks by due date and priority, with due filters', async () => {
    const k = await createTestKit(); // 2026-12-21 08:00
    const due = (s: string) => k.tz.parseDue(s, k.clock.now());
    await k.tasks.create({ title: 'Plus tard', dueAt: due('2026-12-30') });
    await k.tasks.create({ title: 'Sans date', priority: 'high' });
    await k.tasks.create({ title: 'Ce soir', dueAt: due('2026-12-21T19:00') });
    const late = await k.tasks.create({ title: 'Hier', dueAt: due('2026-12-20') });
    expect((await k.tasks.list()).map((t) => t.title)).toEqual(['Hier', 'Ce soir', 'Plus tard', 'Sans date']);
    expect((await k.tasks.list({ dueBefore: k.clock.now() })).map((t) => t.title)).toEqual(['Hier']);
    await k.tasks.setStatus(late.id, 'cancelled');
    expect(await k.tasks.list({ dueBefore: k.clock.now() })).toEqual([]);
    expect(await k.tasks.list({ statuses: ['cancelled'] })).toHaveLength(1);
  });

  it('validates references and inputs', async () => {
    const k = await createTestKit();
    await expect(k.tasks.create({ title: 'x', projectId: 'nope' })).rejects.toThrow(/Projet introuvable/);
    await expect(k.tasks.create({ title: 'x', goalId: 'nope' })).rejects.toThrow(/Objectif introuvable/);
    await expect(k.tasks.create({ title: '' })).rejects.toThrow(/requis/);
    await expect(k.tasks.create({ title: 'x', estimateMin: 0 })).rejects.toThrow(/Estimation/);
  });

  it('goals are listed by horizon and can be achieved', async () => {
    const k = await createTestKit();
    await k.goals.create({ title: 'Long', horizon: 'long' });
    const s = await k.goals.create({ title: 'Court', horizon: 'short' });
    expect((await k.goals.list()).map((g) => g.title)).toEqual(['Court', 'Long']);
    await k.goals.update(s.id, { status: 'achieved' });
    expect((await k.goals.list(['achieved'])).map((g) => g.title)).toEqual(['Court']);
  });

  it('the AI can plan a goal with tasks and complete one', async () => {
    const k = await createTestKit();
    const g = await k.goals.create({ title: 'Courir 10 km', horizon: 'medium' });
    k.ai.push(
      { toolCalls: [{ name: 'task_create', args: { title: 'Courir 3 km', goalId: g.id.slice(0, 8), due: '2026-12-22', estimateMin: 30 } }] },
      (req) => {
        const id = JSON.parse(req.messages.at(-1)!.content).id as string;
        return { text: '', toolCalls: [{ id: 'x', name: 'task_update', args: { id, status: 'done' } }], usage: { input: 1, output: 1 }, model: 'f' };
      },
      { toolCalls: [{ name: 'goal_list', args: {} }] },
      'Bravo.',
    );
    await k.orchestrator.handle('dm', 'j’ai couru 3 km');
    expect(JSON.parse(k.ai.requests[3]!.messages.at(-1)!.content)[0]).toMatchObject({ title: 'Courir 10 km', tasks: '1/1' });
  });
});
