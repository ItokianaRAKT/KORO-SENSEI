import type { FetchFn } from '../integrations/http.js';

type Reply = { status?: number; json?: unknown; headers?: Record<string, string> } | Error;

/** Scripted HTTP transport: replies are consumed in order; every request is recorded. */
export class FakeFetch {
  readonly requests: { url: string; method: string; headers: Record<string, string>; body?: string }[] = [];
  private readonly replies: Reply[] = [];

  push(...replies: Reply[]): this {
    this.replies.push(...replies);
    return this;
  }

  readonly fetch: FetchFn = async (url, init) => {
    this.requests.push({ url, method: init.method ?? 'GET', headers: (init.headers ?? {}) as Record<string, string>, body: init.body as string | undefined });
    const r = this.replies.shift();
    if (r === undefined) throw new Error(`FakeFetch: no scripted reply for ${init.method ?? 'GET'} ${url}`);
    if (r instanceof Error) throw r;
    return new Response(r.json === undefined ? null : JSON.stringify(r.json), { status: r.status ?? 200, headers: r.headers });
  };
}
