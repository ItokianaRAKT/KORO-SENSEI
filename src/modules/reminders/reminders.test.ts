import { describe, expect, it } from 'vitest';
import { createTestKit, type TestKit } from '../../testing/kit.js';
import { jobs } from '../../runtime/jobs/schema.js';
import { eq } from 'drizzle-orm';

const H = 3_600_000;
const at = (k: TestKit, date: string, h: number, m = 0) => k.tz.atLocal(date, h, m);
const contents = (k: TestKit) => k.notifier.delivered.map((d) => d.content);

describe('ReminderService', () => {
  it('fires a one-shot reminder once at its time, then marks it done', async () => {
    const k = await createTestKit(); // 08:00 local
    const r = await k.reminders.create({ message: 'Appeler maman', at: at(k, '2026-12-21', 9) });
    await k.advance(H - 1);
    expect(contents(k)).toEqual([]);
    await k.advance(1);
    await k.advance(H);
    expect(contents(k)).toEqual(['⏰ **Rappel** : Appeler maman']);
    expect((await k.reminders.list(['done']))[0]?.id).toBe(r.id);
  });

  it('rejects past dates and empty messages', async () => {
    const k = await createTestKit();
    await expect(k.reminders.create({ message: 'x', at: at(k, '2026-12-21', 7) })).rejects.toThrow(/Date passée/);
    await expect(k.reminders.create({ message: ' ', at: at(k, '2026-12-21', 9) })).rejects.toThrow(/vide/);
  });

  it('repeats daily at the same local time and lists the next occurrence', async () => {
    const k = await createTestKit();
    await k.reminders.create({ message: 'Eau', at: at(k, '2026-12-21', 9), repeat: 'daily' });
    for (let i = 0; i < 3 * 24; i++) await k.advance(H);
    expect(contents(k)).toHaveLength(3);
    expect((await k.reminders.list())[0]?.nextAt).toEqual(at(k, '2026-12-24', 9));
  });

  it('weekdays skips the weekend', async () => {
    const k = await createTestKit('2026-12-25T05:00:00Z'); // Friday 08:00
    await k.reminders.create({ message: 'Stand-up', at: at(k, '2026-12-25', 9), repeat: 'weekdays' });
    for (let i = 0; i < 4 * 24; i++) await k.advance(H);
    expect(contents(k).filter((c) => c.includes('Stand-up'))).toHaveLength(2); // Friday + Monday (the Sunday weekly review is another message)
  });

  it('pause stops delivery; resume of an overdue one-shot fires immediately', async () => {
    const k = await createTestKit();
    const r = await k.reminders.create({ message: 'Courses', at: at(k, '2026-12-21', 9) });
    await k.reminders.pause(r.id.slice(0, 8));
    await k.advance(2 * H);
    expect(contents(k)).toEqual([]);
    await k.reminders.resume(r.id.slice(0, 8));
    await k.advance(0);
    expect(contents(k)).toEqual(['⏰ **Rappel** : Courses']);
  });

  it('delete prevents delivery', async () => {
    const k = await createTestKit();
    const r = await k.reminders.create({ message: 'x', at: at(k, '2026-12-21', 9) });
    await k.reminders.delete(r.id);
    await k.advance(2 * H);
    expect(contents(k)).toEqual([]);
    await expect(k.reminders.delete(r.id)).rejects.toThrow(/introuvable/);
  });

  it('a reminder missed during downtime is delivered after restart, flagged as late', async () => {
    const first = await createTestKit();
    await first.reminders.create({ message: 'Médicament', at: at(first, '2026-12-21', 9) });
    // process stops; restarts at 15:00 on the same database
    const restarted = await createTestKit(at(first, '2026-12-21', 15).toISOString(), {}, first.db);
    restarted.scheduler.start();
    await restarted.advance(0);
    await restarted.scheduler.stop();
    expect(contents(restarted)[0]).toMatch(/Médicament\n_\(prévu .* envoyé en retard/);
  });

  it('re-running the same occurrence after a crash does not notify twice', async () => {
    const k = await createTestKit();
    const r = await k.reminders.create({ message: 'x', at: at(k, '2026-12-21', 9), repeat: 'daily' });
    await k.advance(H);
    // simulate crash before the job row was finalised: re-run the same occurrence
    await k.db.update(jobs).set({ status: 'pending', runAt: at(k, '2026-12-21', 9).toISOString() }).where(eq(jobs.dedupeKey, `reminder:${r.id}`));
    await k.advance(0);
    expect(contents(k)).toHaveLength(1);
  });

  it('the AI can create and list reminders', async () => {
    const k = await createTestKit();
    k.ai.push(
      { toolCalls: [{ name: 'reminder_create', args: { message: 'Sport', at: '2026-12-21T18:00', repeat: 'daily' } }] },
      { toolCalls: [{ name: 'reminder_list', args: {} }] },
      'C’est noté.',
    );
    await k.orchestrator.handle('dm', 'rappelle-moi le sport tous les jours à 18h');
    const listResult = k.ai.requests[2]!.messages.at(-1)!.content;
    expect(listResult).toContain('Sport');
    expect((await k.reminders.list())[0]?.nextAt).toEqual(at(k, '2026-12-21', 18));
  });
});
