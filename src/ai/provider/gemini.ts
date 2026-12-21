import { ApiError, GoogleGenAI, type Content, type GenerateContentResponse, type Part } from '@google/genai';
import { newId } from '../../core/ids.js';
import { normalize } from './vectors.js';
import { AiError, type ChatMessage, type Embedder, type EmbeddingKind, type LLM, type LLMRequest, type LLMResponse } from './types.js';

const retryOptions = { attempts: 3, initialDelay: 1, maxDelay: 10 };

function mapError(err: unknown): AiError {
  if (err instanceof ApiError) {
    const kind =
      err.status === 429 ? 'rate_limit'
      : err.status === 401 || err.status === 403 ? 'auth'
      : err.status === 400 ? 'invalid_request'
      : err.status >= 500 ? 'unavailable'
      : 'unknown';
    return new AiError(`Gemini ${err.status}: ${err.message}`, kind);
  }
  return new AiError(err instanceof Error ? err.message : String(err), 'unavailable');
}

/** Neutral messages → Gemini contents (consecutive same-role turns are merged). */
export function toGeminiContents(messages: ChatMessage[]): Content[] {
  const out: Content[] = [];
  for (const m of messages) {
    let role: 'user' | 'model';
    let parts: Part[];
    if (m.role === 'user') {
      role = 'user';
      parts = [{ text: m.content }];
    } else if (m.role === 'assistant') {
      role = 'model';
      parts = [
        ...(m.content ? [{ text: m.content }] : []),
        ...(m.toolCalls ?? []).map((c) => ({
          functionCall: { name: c.name, args: c.args },
          ...(typeof c.providerData === 'string' ? { thoughtSignature: c.providerData } : {}),
        })),
      ];
    } else {
      role = 'user';
      parts = [{ functionResponse: { name: m.name, response: { result: m.content } } }];
    }
    const last = out.at(-1);
    if (last && last.role === role) last.parts = [...(last.parts ?? []), ...parts];
    else out.push({ role, parts });
  }
  return out;
}

export function fromGeminiResponse(res: GenerateContentResponse, model: string): LLMResponse {
  const parts = res.candidates?.[0]?.content?.parts ?? [];
  const text = parts
    .filter((p) => typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('');
  const toolCalls = parts
    .filter((p) => p.functionCall?.name)
    .map((p) => ({
      id: p.functionCall?.id ?? newId(),
      name: p.functionCall?.name as string,
      args: p.functionCall?.args ?? {},
      providerData: p.thoughtSignature,
    }));
  const u = res.usageMetadata;
  return {
    text,
    toolCalls,
    model,
    usage: { input: u?.promptTokenCount ?? 0, output: (u?.totalTokenCount ?? 0) - (u?.promptTokenCount ?? 0) },
  };
}

export class GeminiLLM implements LLM {
  private readonly client: GoogleGenAI;
  constructor(
    apiKey: string,
    readonly model: string,
  ) {
    this.client = new GoogleGenAI({ apiKey, httpOptions: { retryOptions } });
  }

  async complete(req: LLMRequest): Promise<LLMResponse> {
    try {
      const res = await this.client.models.generateContent({
        model: this.model,
        contents: toGeminiContents(req.messages),
        config: {
          systemInstruction: req.system,
          maxOutputTokens: req.maxOutputTokens,
          ...(req.json ? { responseMimeType: 'application/json' } : {}),
          ...(req.tools?.length
            ? {
                tools: [
                  {
                    functionDeclarations: req.tools.map((t) => ({
                      name: t.name,
                      description: t.description,
                      parametersJsonSchema: t.parameters,
                    })),
                  },
                ],
              }
            : {}),
        },
      });
      return fromGeminiResponse(res, this.model);
    } catch (err) {
      throw mapError(err);
    }
  }
}

/** gemini-embedding-001: multilingual (French included), truncated to 768 dims via MRL. */
export class GeminiEmbedder implements Embedder {
  readonly dimensions = 768;
  private readonly client: GoogleGenAI;
  constructor(
    apiKey: string,
    readonly model: string,
  ) {
    this.client = new GoogleGenAI({ apiKey, httpOptions: { retryOptions } });
  }

  async embed(texts: string[], kind: EmbeddingKind): Promise<Float32Array[]> {
    if (texts.length === 0) return [];
    try {
      const res = await this.client.models.embedContent({
        model: this.model,
        contents: texts,
        config: {
          taskType: kind === 'query' ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT',
          outputDimensionality: this.dimensions,
        },
      });
      const vectors = (res.embeddings ?? []).map((e) => normalize(e.values ?? []));
      if (vectors.length !== texts.length) throw new AiError('Embedding count mismatch', 'unknown');
      return vectors;
    } catch (err) {
      throw err instanceof AiError ? err : mapError(err);
    }
  }
}
