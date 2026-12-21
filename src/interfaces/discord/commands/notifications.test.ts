import { describe, expect, it } from 'vitest';
import { fakeOptions } from '../../../testing/commands.js';
import { createTestKit, OWNER_ID } from '../../../testing/kit.js';
import { FakeNotifier } from '../../../testing/notifier.js';
import { handleCommand } from '../handlers.js';

describe('/notifications', () => {
  it('shows history and toggles pause', async () => {
    const k = createTestKit();
    k.notifications.attach(new FakeNotifier());
    k.notifications.enqueue({ dedupeKey: 'x', kind: 'reminder', content: 'Appeler maman' });
    await k.notifications.flush();
    expect((await handleCommand('notifications', OWNER_ID, fakeOptions('historique'), k)).content).toMatch(/✅ .* reminder · Appeler maman/);
    expect((await handleCommand('notifications', OWNER_ID, fakeOptions('pause', { heures: 2 }), k)).content).toMatch(/10:00/);
    expect(k.notifications.pausedUntil()).toBeDefined();
    await handleCommand('notifications', OWNER_ID, fakeOptions('reprendre'), k);
    expect(k.notifications.pausedUntil()).toBeUndefined();
  });
});
