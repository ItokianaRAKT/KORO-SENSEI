import { and, desc, eq } from 'drizzle-orm';
import type { Clock } from '../core/clock.js';
import { newId } from '../core/ids.js';
import type { Db } from '../db/client.js';
import type { ChatMessage } from './provider/types.js';
import { conversations, messages } from './schema.js';

export class ConversationStore {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
  ) {}

  /** Active conversation of a channel, created on first use. */
  active(channel: string): string {
    const row = this.db
      .select({ id: conversations.id })
      .from(conversations)
      .where(and(eq(conversations.channel, channel), eq(conversations.active, true)))
      .get();
    if (row) return row.id;
    const now = this.clock.now().toISOString();
    const id = newId();
    this.db.insert(conversations).values({ id, channel, active: true, createdAt: now, updatedAt: now }).run();
    return id;
  }

  /** Closes the active conversation: the next message starts with an empty context. */
  reset(channel: string): void {
    this.db
      .update(conversations)
      .set({ active: false, updatedAt: this.clock.now().toISOString() })
      .where(and(eq(conversations.channel, channel), eq(conversations.active, true)))
      .run();
  }

  append(conversationId: string, m: ChatMessage): void {
    this.db
      .insert(messages)
      .values({
        conversationId,
        at: this.clock.now().toISOString(),
        role: m.role,
        content: m.content,
        toolCalls: m.role === 'assistant' ? m.toolCalls : undefined,
        toolCallId: m.role === 'tool' ? m.toolCallId : undefined,
        toolName: m.role === 'tool' ? m.name : undefined,
      })
      .run();
  }

  /** Last `limit` messages, starting at a user message so tool exchanges are never cut in half. */
  history(conversationId: string, limit = 30): ChatMessage[] {
    const rows = this.db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, conversationId))
      .orderBy(desc(messages.id))
      .limit(limit)
      .all()
      .reverse();
    const start = rows.findIndex((r) => r.role === 'user');
    if (start === -1) return [];
    return rows.slice(start).map((r): ChatMessage => {
      if (r.role === 'user') return { role: 'user', content: r.content };
      if (r.role === 'assistant') return { role: 'assistant', content: r.content, toolCalls: r.toolCalls ?? undefined };
      return { role: 'tool', content: r.content, toolCallId: r.toolCallId ?? '', name: r.toolName ?? '' };
    });
  }
}
