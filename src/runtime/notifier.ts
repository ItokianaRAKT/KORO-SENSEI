/** Outbound port: how Kuro reaches the owner. Discord is one implementation. */
export interface OutgoingMessage {
  content: string;
  /** Pending confirmations to render as approve/reject controls. */
  confirmations?: { id: string; summary: string }[];
}

export interface Notifier {
  /** Delivers a message; resolves with the transport's message id once accepted. */
  send(message: OutgoingMessage): Promise<{ id: string }>;
}
