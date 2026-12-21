import { describe, expect, it } from 'vitest';
import { createTestKit } from '../../testing/kit.js';

const H = 3_600_000;

describe('CommitmentService', () => {
  it('creates reminders 24h and 1h before, delivered at the right times', async () => {
    const k = createTestKit(); // Mon 08:00
    k.commitments.create({ description: 'Rendre le rapport', counterpart: 'Mme Rabe', dueAt: k.tz.atLocal('2026-12-23', 10) });
    expect(k.reminders.list().map((r) => r.nextAt)).toEqual([k.tz.atLocal('2026-12-22', 10), k.tz.atLocal('2026-12-23', 9)]);
    for (let i = 0; i < 49; i++) await k.advance(H);
    expect(k.notifier.delivered.map((d) => d.content)).toEqual([
      '⏰ **Rappel** : Engagement (envers Mme Rabe) : Rendre le rapport — échéance mer. 23 déc. 2026 à 10:00',
      '⏰ **Rappel** : Engagement (envers Mme Rabe) : Rendre le rapport — échéance mer. 23 déc. 2026 à 10:00',
    ]);
  });

  it('skips reminders already in the past and derives lateness', async () => {
    const k = createTestKit();
    const c = k.commitments.create({ description: 'Appeler', dueAt: k.tz.atLocal('2026-12-21', 8, 30) });
    expect(k.reminders.list()).toHaveLength(0); // 24h and 1h before are both past
    expect(c.late).toBe(false);
    k.clock.advance(H);
    expect(k.commitments.late().map((x) => x.description)).toEqual(['Appeler']);
  });

  it('keeping or cancelling clears linked reminders; reopening and rescheduling re-arm them', () => {
    const k = createTestKit();
    const c = k.commitments.create({ description: 'Payer le loyer', dueAt: k.tz.atLocal('2026-12-28', 12) });
    expect(k.reminders.forTarget('commitment', c.id)).toHaveLength(2);
    k.commitments.setStatus(c.id, 'done');
    expect(k.reminders.forTarget('commitment', c.id)).toHaveLength(0);
    expect(k.commitments.list(['done'])[0]?.doneAt).toBeTruthy();
    k.commitments.setStatus(c.id, 'open');
    expect(k.reminders.forTarget('commitment', c.id)).toHaveLength(2);
    k.commitments.reschedule(c.id, k.tz.atLocal('2026-12-21', 20));
    expect(k.reminders.forTarget('commitment', c.id).map((r) => r.firstAt)).toEqual([k.tz.atLocal('2026-12-21', 19).toISOString()]);
  });

  it('the AI records a commitment', async () => {
    const k = createTestKit();
    k.ai.push({ toolCalls: [{ name: 'commitment_create', args: { description: 'Aider Hery à déménager', due: '2026-12-26T09:00', counterpart: 'Hery' } }] }, 'Noté.');
    await k.orchestrator.handle('dm', 'j’ai promis à Hery de l’aider samedi 9h');
    expect(k.commitments.list()[0]).toMatchObject({ counterpart: 'Hery', dueAt: k.tz.atLocal('2026-12-26', 9).toISOString() });
  });
});
