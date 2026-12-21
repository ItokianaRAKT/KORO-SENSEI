/** Provider-neutral AI contracts. Nothing outside ai/provider knows which vendor is used. */

export type JsonSchema = Record<string, unknown>;

export interface ToolSpec {
  name: string;
  description: string;
  parameters: JsonSchema;
}

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
  /** Opaque vendor data that must be echoed back (e.g. Gemini thought signatures). */
  providerData?: unknown;
}

export type ChatMessage =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: ToolCall[] }
  | { role: 'tool'; toolCallId: string; name: string; content: string };

export const aiPurposes = ['chat', 'analysis', 'summary', 'extraction', 'embedding'] as const;
export type AiPurpose = (typeof aiPurposes)[number];

export interface LLMRequest {
  purpose: AiPurpose;
  system?: string;
  messages: ChatMessage[];
  tools?: ToolSpec[];
  /** Ask for a JSON object answer (no tools). */
  json?: boolean;
  maxOutputTokens?: number;
}

export interface TokenUsage {
  input: number;
  output: number;
}

export interface LLMResponse {
  text: string;
  toolCalls: ToolCall[];
  usage: TokenUsage;
  model: string;
}

export interface LLM {
  readonly model: string;
  complete(req: LLMRequest): Promise<LLMResponse>;
}

export type EmbeddingKind = 'document' | 'query';

export interface Embedder {
  readonly model: string;
  readonly dimensions: number;
  /** Returns L2-normalised vectors, one per input text. */
  embed(texts: string[], kind: EmbeddingKind): Promise<Float32Array[]>;
}

export class AiError extends Error {
  override readonly name = 'AiError';
  constructor(
    message: string,
    readonly kind: 'budget' | 'rate_limit' | 'unavailable' | 'invalid_request' | 'auth' | 'unknown',
  ) {
    super(message);
  }
}
