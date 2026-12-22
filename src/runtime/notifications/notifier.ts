/** Outbound port: how Koro reaches the owner. Discord is one implementation. */
export interface OutgoingMessage {
  content: string;
  /** Pending confirmations to render as approve/reject controls. */
  confirmations?: { id: string; summary: string }[];
}

export interface Notifier {
  /**
   * Delivers a message; resolves with the transport's message id once accepted.
   * `idempotencyKey`, when given, lets the transport drop a resend of the same message.
   */
  send(message: OutgoingMessage, idempotencyKey?: string): Promise<{ id: string }>;
}
