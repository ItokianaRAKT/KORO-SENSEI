import { normalize } from '../ai/provider/vectors.js';
import type { Embedder, LLM, LLMRequest, LLMResponse, ToolCall } from '../ai/provider/types.js';

type Step = string | { text?: string; toolCalls?: Omit<ToolCall, 'id'>[] } | ((req: LLMRequest) => LLMResponse | string);

/** Scripted LLM: returns each step in order and records every request. */
export class FakeLLM implements LLM {
  readonly model = 'fake-llm';
  readonly requests: LLMRequest[] = [];
  private i = 0;
  constructor(private readonly steps: Step[] = []) {}

  push(...steps: Step[]): this {
    this.steps.push(...steps);
    return this;
  }

  async complete(req: LLMRequest): Promise<LLMResponse> {
    this.requests.push(structuredClone(req));
    const step = this.steps[this.i++];
    if (step === undefined) throw new Error(`FakeLLM: no scripted step #${this.i}`);
    const out = typeof step === 'function' ? step(req) : step;
    if (typeof out !== 'string' && 'model' in out) return out as LLMResponse;
    const s: { text?: string; toolCalls?: Omit<ToolCall, 'id'>[] } = typeof out === 'string' ? { text: out } : out;
    return {
      text: s.text ?? '',
      toolCalls: (s.toolCalls ?? []).map((c, n) => ({ ...c, id: `call-${this.i}-${n}` })),
      usage: { input: 10, output: 5 },
      model: this.model,
    };
  }
}

/** Deterministic bag-of-words embedder: texts sharing words are similar. */
export class FakeEmbedder implements Embedder {
  readonly model = 'fake-embedder';
  readonly dimensions = 64;
  calls = 0;

  async embed(texts: string[]): Promise<Float32Array[]> {
    this.calls++;
    return texts.map((t) => {
      const v = new Float32Array(this.dimensions);
      for (const w of t.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').match(/\p{L}{3,}/gu) ?? []) {
        let h = 0;
        for (const ch of w) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
        v[h % this.dimensions] = (v[h % this.dimensions] as number) + 1;
      }
      return normalize(v);
    });
  }
}
