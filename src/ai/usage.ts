import { gte, sql } from 'drizzle-orm';
import type { Clock } from '../core/clock.js';
import type { TimeZone } from '../core/time.js';
import type { Db } from '../db/client.js';
import { aiCalls } from './schema.js';
import { AiError, type AiPurpose, type Embedder, type EmbeddingKind, type LLM, type LLMRequest, type LLMResponse } from './provider/types.js';

/** Records every AI call and enforces the daily token budget (local day). */
export class AiUsage {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly tz: TimeZone,
    private readonly dailyBudget: number,
  ) {}

  record(purpose: AiPurpose, model: string, tokensIn: number, tokensOut: number, error?: string): void {
    this.db
      .insert(aiCalls)
      .values({ at: this.clock.now().toISOString(), purpose, model, tokensIn, tokensOut, error })
      .run();
  }

  usedSince(since: Date): { calls: number; tokens: number; errors: number } {
    const row = this.db
      .select({
        calls: sql<number>`count(*)`,
        tokens: sql<number>`coalesce(sum(${aiCalls.tokensIn} + ${aiCalls.tokensOut}), 0)`,
        errors: sql<number>`count(${aiCalls.error})`,
      })
      .from(aiCalls)
      .where(gte(aiCalls.at, since.toISOString()))
      .get();
    return row ?? { calls: 0, tokens: 0, errors: 0 };
  }

  usedToday() {
    return this.usedSince(this.tz.startOfLocalDay(this.clock.now()));
  }

  remainingToday(): number {
    if (this.dailyBudget === 0) return Infinity;
    return Math.max(0, this.dailyBudget - this.usedToday().tokens);
  }

  assertBudget(): void {
    if (this.remainingToday() <= 0)
      throw new AiError(`Budget IA journalier atteint (${this.dailyBudget} tokens). Reprise demain.`, 'budget');
  }
}

export class TrackedLLM implements LLM {
  constructor(
    private readonly inner: LLM,
    private readonly usage: AiUsage,
  ) {}

  get model(): string {
    return this.inner.model;
  }

  async complete(req: LLMRequest): Promise<LLMResponse> {
    this.usage.assertBudget();
    try {
      const res = await this.inner.complete(req);
      this.usage.record(req.purpose, res.model, res.usage.input, res.usage.output);
      return res;
    } catch (err) {
      this.usage.record(req.purpose, this.model, 0, 0, err instanceof Error ? err.message : String(err));
      throw err;
    }
  }
}

export class TrackedEmbedder implements Embedder {
  constructor(
    private readonly inner: Embedder,
    private readonly usage: AiUsage,
  ) {}

  get model(): string {
    return this.inner.model;
  }
  get dimensions(): number {
    return this.inner.dimensions;
  }

  async embed(texts: string[], kind: EmbeddingKind): Promise<Float32Array[]> {
    this.usage.assertBudget();
    // shortcut: the embeddings API returns no token count; ~4 chars per token is used as an estimate.
    const estimate = Math.ceil(texts.reduce((n, t) => n + t.length, 0) / 4);
    try {
      const out = await this.inner.embed(texts, kind);
      this.usage.record('embedding', this.model, estimate, 0);
      return out;
    } catch (err) {
      this.usage.record('embedding', this.model, 0, 0, err instanceof Error ? err.message : String(err));
      throw err;
    }
  }
}
