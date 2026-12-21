import { describe, expect, it } from 'vitest';
import { createTestKit } from '../../testing/kit.js';

const H = 3_600_000;
const at = (k: ReturnType<typeof createTestKit>, date: string, h: number, m = 0) => k.tz.atLocal(date, h, m);
const contents = (k: ReturnType<typeof createTestKit>) => k.notifier.delivered.map((d) => d.content);

describe('ReminderService', () => {
  it('fires a one-shot reminder once at its time, then marks it done', async () => {
    const k = createTestKit(); // 08:00 local
    const r = k.reminders.create({ message: 'Appeler maman', at: at(k, '2026-12-21', 9) });
    await k.advance(H - 1);
    expect(contents(k)).toEqual([]);
    await k.advance(1);
    await k.advance(H);
    expect(contents(k)).toEqual(['⏰ **Rappel** : Appeler maman']);
    expect(k.reminders.list(['done'])[0]?.id).toBe(r.id);
  });

  it('rejects past dates and empty messages', () => {
    const k = createTestKit();
    expect(() => k.reminders.create({ message: 'x', at: at(k, '2026-12-21', 7) })).toThrow(/Date passée/);
    expect(() => k.reminders.create({ message: ' ', at: at(k, '2026-12-21', 9) })).toThrow(/vide/);
  });

  it('repeats daily at the same local time and lists the next occurrence', async () => {
    const k = createTestKit();
    k.reminders.create({ message: 'Eau', at: at(k, '2026-12-21', 9), repeat: 'daily' });
    for (let i = 0; i < 3 * 24; i++) await k.advance(H);
    expect(contents(k)).toHaveLength(3);
    expect(k.reminders.list()[0]?.nextAt).toEqual(at(k, '2026-12-24', 9));
  });

  it('weekdays skips the weekend', async () => {
    const k = createTestKit('2026-12-25T05:00:00Z'); // Friday 08:00
    k.reminders.create({ message: 'Stand-up', at: at(k, '2026-12-25', 9), repeat: 'weekdays' });
    for (let i = 0; i < 4 * 24; i++) await k.advance(H);
    expect(contents(k)).toHaveLength(2); // Friday + Monday
  });

  it('pause stops delivery; resume of an overdue one-shot fires immediately', async () => {
    const k = createTestKit();
    const r = k.reminders.create({ message: 'Courses', at: at(k, '2026-12-21', 9) });
    k.reminders.pause(r.id.slice(0, 8));
    await k.advance(2 * H);
    expect(contents(k)).toEqual([]);
    k.reminders.resume(r.id.slice(0, 8));
    await k.advance(0);
    expect(contents(k)).toEqual(['⏰ **Rappel** : Courses']);
  });

  it('delete prevents delivery', async () => {
    const k = createTestKit();
    const r = k.reminders.create({ message: 'x', at: at(k, '2026-12-21', 9) });
    k.reminders.delete(r.id);
    await k.advance(2 * H);
    expect(contents(k)).toEqual([]);
    expect(() => k.reminders.delete(r.id)).toThrow(/introuvable/);
  });

  it('a reminder missed during downtime is delivered after restart, flagged as late', async () => {
    const first = createTestKit();
    first.reminders.create({ message: 'Médicament', at: at(first, '2026-12-21', 9) });
    // process stops; restarts at 15:00 on the same database
    const restarted = createTestKit(at(first, '2026-12-21', 15).toISOString(), {}, first.db);
    restarted.scheduler.start();
    await restarted.advance(0);
    await restarted.scheduler.stop();
    expect(contents(restarted)[0]).toMatch(/Médicament\n_\(prévu .* envoyé en retard/);
  });

  it('re-running the same occurrence after a crash does not notify twice', async () => {
    const k = createTestKit();
    const r = k.reminders.create({ message: 'x', at: at(k, '2026-12-21', 9), repeat: 'daily' });
    await k.advance(H);
    // simulate crash before the job row was finalised: re-run the same occurrence
    k.db.$client.prepare(`update jobs set status='pending', run_at=? where dedupe_key=?`).run(at(k, '2026-12-21', 9).toISOString(), `reminder:${r.id}`);
    await k.advance(0);
    expect(contents(k)).toHaveLength(1);
  });

  it('the AI can create and list reminders', async () => {
    const k = createTestKit();
    k.ai.push(
      { toolCalls: [{ name: 'reminder_create', args: { message: 'Sport', at: '2026-12-21T18:00', repeat: 'daily' } }] },
      { toolCalls: [{ name: 'reminder_list', args: {} }] },
      'C’est noté.',
    );
    await k.orchestrator.handle('dm', 'rappelle-moi le sport tous les jours à 18h');
    const listResult = k.ai.requests[2]!.messages.at(-1)!.content;
    expect(listResult).toContain('Sport');
    expect(k.reminders.list()[0]?.nextAt).toEqual(at(k, '2026-12-21', 18));
  });
});
