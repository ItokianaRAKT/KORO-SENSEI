import type { Notifier, OutgoingMessage } from '../runtime/notifications/notifier.js';

/** Records deliveries; like Discord's nonce, a reused idempotency key is not delivered twice. */
export class FakeNotifier implements Notifier {
  readonly delivered: OutgoingMessage[] = [];
  private readonly seen = new Map<string, string>();
  failNext = 0;
  hang = false;

  async send(message: OutgoingMessage, key?: string): Promise<{ id: string }> {
    if (this.hang) return new Promise(() => undefined);
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error('transport down');
    }
    const existing = key ? this.seen.get(key) : undefined;
    if (existing) return { id: existing };
    const id = `msg-${this.delivered.length + 1}`;
    this.delivered.push(message);
    if (key) this.seen.set(key, id);
    return { id };
  }
}
