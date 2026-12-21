import { describe, expect, it } from 'vitest';
import { createTestKit } from '../../testing/kit.js';

const H = 3_600_000;

describe('CommitmentService', () => {
  it('creates reminders 24h and 1h before, delivered at the right times', async () => {
    const k = await createTestKit(); // Mon 08:00
    await k.commitments.create({ description: 'Rendre le rapport', counterpart: 'Mme Rabe', dueAt: k.tz.atLocal('2026-12-23', 10) });
    expect((await k.reminders.list()).map((r) => r.nextAt)).toEqual([k.tz.atLocal('2026-12-22', 10), k.tz.atLocal('2026-12-23', 9)]);
    for (let i = 0; i < 49; i++) await k.advance(H);
    expect(k.notifier.delivered.map((d) => d.content)).toEqual([
      '⏰ **Rappel** : Engagement (envers Mme Rabe) : Rendre le rapport — échéance mer. 23 déc. 2026 à 10:00',
      '⏰ **Rappel** : Engagement (envers Mme Rabe) : Rendre le rapport — échéance mer. 23 déc. 2026 à 10:00',
    ]);
  });

  it('skips reminders already in the past and derives lateness', async () => {
    const k = await createTestKit();
    const c = await k.commitments.create({ description: 'Appeler', dueAt: k.tz.atLocal('2026-12-21', 8, 30) });
    expect(await k.reminders.list()).toHaveLength(0); // 24h and 1h before are both past
    expect(c.late).toBe(false);
    k.clock.advance(H);
    expect((await k.commitments.late()).map((x) => x.description)).toEqual(['Appeler']);
  });

  it('keeping or cancelling clears linked reminders; reopening and rescheduling re-arm them', async () => {
    const k = await createTestKit();
    const c = await k.commitments.create({ description: 'Payer le loyer', dueAt: k.tz.atLocal('2026-12-28', 12) });
    expect(await k.reminders.forTarget('commitment', c.id)).toHaveLength(2);
    await k.commitments.setStatus(c.id, 'done');
    expect(await k.reminders.forTarget('commitment', c.id)).toHaveLength(0);
    expect((await k.commitments.list(['done']))[0]?.doneAt).toBeTruthy();
    await k.commitments.setStatus(c.id, 'open');
    expect(await k.reminders.forTarget('commitment', c.id)).toHaveLength(2);
    await k.commitments.reschedule(c.id, k.tz.atLocal('2026-12-21', 20));
    expect((await k.reminders.forTarget('commitment', c.id)).map((r) => r.firstAt)).toEqual([k.tz.atLocal('2026-12-21', 19).toISOString()]);
  });

  it('the AI records a commitment', async () => {
    const k = await createTestKit();
    k.ai.push({ toolCalls: [{ name: 'commitment_create', args: { description: 'Aider Hery à déménager', due: '2026-12-26T09:00', counterpart: 'Hery' } }] }, 'Noté.');
    await k.orchestrator.handle('dm', 'j’ai promis à Hery de l’aider samedi 9h');
    expect((await k.commitments.list())[0]).toMatchObject({ counterpart: 'Hery', dueAt: k.tz.atLocal('2026-12-26', 9).toISOString() });
  });
});
