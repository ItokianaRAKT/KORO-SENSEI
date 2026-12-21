import { sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { createTestKit, type TestKit } from '../../testing/kit.js';
import { monitorCycles } from './schema.js';
import { MAX_AI_ESCALATIONS_PER_DAY } from './service.js';

const H = 3_600_000;
const DAY = 24 * H;
const proactive = (k: TestKit) => k.notifier.delivered.filter((m) => m.content.startsWith('🔔'));
const coachCalls = (k: TestKit) => k.ai.requests.filter((r) => r.system?.includes('coach personnel')).length;
const overdue = (k: TestKit, title: string, priority: 'high' | 'medium' = 'medium') =>
  k.tasks.create({ title, priority, dueAt: new Date(k.clock.now().getTime() - H) });

describe('MonitoringService', () => {
  it('runs exactly the 17 hourly cycles 07:00–23:00 and reports a situation once', async () => {
    const k = await createTestKit('2026-12-21T03:30:00Z'); // 06:30 local
    await overdue(k, 'Rendre le rapport');
    for (let i = 0; i < 24; i++) await k.advance(H); // until 06:30 the next day
    const slots = (await k.db.select().from(monitorCycles).orderBy(monitorCycles.slot)).map((c) => c.slot.slice(11));
    expect(slots).toEqual(Array.from({ length: 17 }, (_, i) => String(7 + i).padStart(2, '0')));
    const msgs = proactive(k);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]!.content).toMatch(/Point de 07:\d\d[\s\S]*Tâche en retard : Rendre le rapport/);
    expect(coachCalls(k)).toBe(0); // one medium finding: no AI
  });

  it('escalates serious situations to the AI at most MAX_AI_ESCALATIONS_PER_DAY times a day', async () => {
    const k = await createTestKit('2026-12-21T03:30:00Z');
    k.ai.push(...Array.from({ length: 20 }, (_, i) => `Conseil ${i + 1}`));
    for (let i = 0; i < 17; i++) {
      await overdue(k, `Urgent ${i}`, 'high');
      await k.advance(H);
    }
    expect(coachCalls(k)).toBe(MAX_AI_ESCALATIONS_PER_DAY);
    const msgs = proactive(k);
    expect(msgs).toHaveLength(17);
    expect(msgs[0]!.content).toContain('💡 Conseil 1');
    expect(msgs[16]!.content).not.toContain('💡');
    const used = await k.db.select({ n: sql<number>`sum(${monitorCycles.aiCalls})::int` }).from(monitorCycles);
    expect(used[0]!.n).toBe(MAX_AI_ESCALATIONS_PER_DAY);
  });

  it('on overload, prepares the day plan behind a confirmation button', async () => {
    const k = await createTestKit(); // Mon 08:00 local
    await k.planning.addAvailability(1, '09:00', '12:00');
    await k.tasks.create({ title: 'Énorme', estimateMin: 400, dueAt: k.tz.parseDue('2026-12-21', k.clock.now()) });
    const r = await k.monitoring.runCycle();
    expect(r?.findings.map((f) => f.detector)).toContain('overload_today');
    await k.notifications.flush();
    const msg = proactive(k)[0]!;
    expect(msg.content).toMatch(/Surcharge[\s\S]*plan du jour/);
    expect(msg.confirmations).toHaveLength(1);
    expect(await k.tools.executeConfirmed(msg.confirmations![0]!.id, true)).toMatch(/reminders/);
  });

  it('a cycle interrupted after queuing its message is completed on re-run without a second message', async () => {
    const k = await createTestKit();
    await overdue(k, 'Facture');
    const enqueue = k.notifications.enqueue.bind(k.notifications);
    const spy = vi.spyOn(k.notifications, 'enqueue').mockImplementationOnce(async (n) => {
      await enqueue(n);
      throw new Error('crash');
    });
    await expect(k.monitoring.runCycle()).rejects.toThrow('crash');
    spy.mockRestore();
    const again = await k.monitoring.runCycle();
    expect(again?.findings).toHaveLength(1);
    expect(await k.monitoring.runCycle()).toBeNull(); // slot finished
    await k.notifications.flush();
    expect(proactive(k)).toHaveLength(1);
    expect((await k.monitoring.recentDetections()).map((d) => d.detector)).toEqual(['tasks_overdue']);
  });

  it('reminds about an idle project once per idle week', async () => {
    const k = await createTestKit();
    await k.projects.create({ title: 'Roman' });
    const stale = async () => ((await k.monitoring.runCycle())?.findings ?? []).filter((f) => f.detector === 'projects_stale');
    k.clock.advance(6 * DAY);
    expect(await stale()).toHaveLength(0);
    k.clock.advance(2 * DAY); // 8 days idle
    expect(await stale()).toHaveLength(1);
    k.clock.advance(DAY);
    expect(await stale()).toHaveLength(0);
    k.clock.advance(6 * DAY); // 15 days idle
    expect((await stale())[0]?.message).toMatch(/14 jours/);
  });
});
