import { describe, expect, it } from 'vitest';
import { silentLogger } from '../../core/logger.js';
import { createTestKit, type TestKit } from '../../testing/kit.js';
import { TaskSyncService } from './service.js';

const remote = (k: TestKit) => [...k.fakeTaskList.tasks.values()];
const later = (k: TestKit) => k.clock.advance(60_000);

describe('TaskSyncService', () => {
  it('exports open tasks once to a dedicated list, then only changes', async () => {
    const k = await createTestKit();
    const t = await k.tasks.create({ title: 'Payer le loyer', notes: 'avant le 5', dueAt: k.tz.parse('2026-12-24T10:00') });
    await k.tasks.setStatus((await k.tasks.create({ title: 'Déjà fait' })).id, 'done');
    expect((await k.taskSync.sync())?.pushed).toEqual({ created: 1, updated: 0, removed: 0 });
    expect([...k.fakeTaskList.lists.values()]).toEqual(['Kuro-sensei']);
    expect(remote(k).map((r) => [r.title, r.notes, r.due, r.completed])).toEqual([['Payer le loyer', 'avant le 5', '2026-12-24', false]]);
    later(k);
    expect(await k.taskSync.sync()).toEqual({ pulled: { created: 0, updated: 0, closed: 0 }, pushed: { created: 0, updated: 0, removed: 0 }, skipped: [] });
    later(k);
    await k.tasks.setStatus(t.id, 'done');
    await k.taskSync.sync();
    expect(remote(k)[0]!.completed).toBe(true);
  });

  it('applies changes made directly in Google Tasks: edit, complete, reopen, delete, new task', async () => {
    const k = await createTestKit();
    const t = await k.tasks.create({ title: 'Lire', dueAt: k.tz.parse('2026-12-24T10:00') });
    await k.taskSync.sync();
    const g = remote(k)[0]!;
    later(k);
    k.fakeTaskList.edit(g.id, { title: 'Lire le livre', completed: true });
    await k.fakeTaskList.addRemote({ title: 'Acheter du pain', due: '2026-12-22' });
    const r = await k.taskSync.sync();
    expect(r?.pulled).toEqual({ created: 1, updated: 1, closed: 0 });
    const local = await k.tasks.find(t.id);
    expect([local.title, local.status, local.dueAt]).toEqual(['Lire le livre', 'done', k.tz.parse('2026-12-24T10:00').toISOString()]); // time of day kept
    const bread = (await k.tasks.list()).find((x) => x.title === 'Acheter du pain')!;
    expect(bread.dueAt).toBe(k.tz.atLocal('2026-12-22', 23, 59).toISOString());
    expect(r?.pushed.created).toBe(0); // the imported task is not sent back

    later(k);
    k.fakeTaskList.edit(g.id, { completed: false });
    await k.taskSync.sync();
    expect((await k.tasks.find(t.id)).status).toBe('todo');
    later(k);
    k.fakeTaskList.edit(g.id, { deleted: true });
    expect((await k.taskSync.sync())?.pulled.closed).toBe(1);
    expect((await k.tasks.find(t.id)).status).toBe('cancelled');
  });

  it('when both sides changed, the most recent change wins', async () => {
    const k = await createTestKit();
    const t = await k.tasks.create({ title: 'A' });
    await k.taskSync.sync();
    const g = remote(k)[0]!;
    later(k);
    k.fakeTaskList.edit(g.id, { title: 'Distant' });
    later(k);
    await k.tasks.update(t.id, { title: 'Local plus récent' });
    await k.taskSync.sync();
    expect((await k.tasks.find(t.id)).title).toBe('Local plus récent');
    expect(remote(k)[0]!.title).toBe('Local plus récent');

    later(k);
    await k.tasks.update(t.id, { title: 'Local' });
    later(k);
    k.fakeTaskList.edit(g.id, { title: 'Distant plus récent' });
    await k.taskSync.sync();
    expect((await k.tasks.find(t.id)).title).toBe('Distant plus récent');
    expect(remote(k)[0]!.title).toBe('Distant plus récent');
  });

  it('cancelling internally removes the remote task; a refused remote completion is reported, not lost silently', async () => {
    const k = await createTestKit();
    const parent = await k.tasks.create({ title: 'Parent' });
    await k.tasks.create({ title: 'Enfant', parentId: parent.id });
    const gone = await k.tasks.create({ title: 'Annulée' });
    await k.taskSync.sync();
    later(k);
    await k.tasks.setStatus(gone.id, 'cancelled');
    const p = remote(k).find((r) => r.title === 'Parent')!;
    k.fakeTaskList.edit(p.id, { completed: true });
    const r = await k.taskSync.sync();
    expect(r?.pushed.removed).toBe(1);
    expect(remote(k).find((x) => x.title === 'Annulée')!.deleted).toBe(true);
    expect(r?.skipped[0]).toMatch(/« Parent » : 1 sous-tâche\(s\) encore ouverte\(s\)/);
  });

  it('does nothing while Google Tasks is not connected; after a reset everything is exported again', async () => {
    const k = await createTestKit();
    await k.tasks.create({ title: 'X' });
    const off = new TaskSyncService(k.db, k.clock, k.tz, k.settings, k.tasks, k.fakeTaskList, async () => false, silentLogger);
    expect(await off.sync()).toBeNull();
    expect(remote(k)).toHaveLength(0);
    await k.taskSync.sync();
    await k.taskSync.reset();
    const again = await k.taskSync.sync();
    expect([again?.pulled.created, again?.pushed.created]).toEqual([0, 0]); // former export matched, no duplicate
    expect((await k.tasks.list()).map((t) => t.title)).toEqual(['X']);
    expect(remote(k)).toHaveLength(1);
  });
});
