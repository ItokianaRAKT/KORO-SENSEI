import { IntegrationError, kindFromStatus } from './errors.js';

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

export interface HttpRequest {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  query?: Record<string, string | number | boolean | undefined>;
  headers?: Record<string, string>;
  /** Sent as JSON, or as-is when a URLSearchParams (form). */
  body?: unknown;
}

export interface HttpOptions {
  fetch?: FetchFn;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
  maxAttempts?: number;
  /** Longest wait honoured for a Retry-After before giving up. */
  maxRetryAfterMs?: number;
}

const RETRYABLE = new Set([429, 500, 502, 503, 504, 529]);

/**
 * JSON over HTTP for integrations: timeout, retries with exponential backoff and jitter on 429/5xx and network
 * errors (Retry-After honoured), normalised IntegrationError. Never logs headers or bodies (tokens).
 */
export class HttpClient {
  private readonly fetch: FetchFn;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly timeoutMs: number;
  private readonly maxAttempts: number;
  private readonly maxRetryAfterMs: number;

  constructor(
    private readonly provider: string,
    o: HttpOptions = {},
  ) {
    this.fetch = o.fetch ?? ((url, init) => fetch(url, init));
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.timeoutMs = o.timeoutMs ?? 20_000;
    this.maxAttempts = o.maxAttempts ?? 4;
    this.maxRetryAfterMs = o.maxRetryAfterMs ?? 60_000;
  }

  async request<T>(req: HttpRequest): Promise<T> {
    const url = new URL(req.url);
    for (const [k, v] of Object.entries(req.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
    const form = req.body instanceof URLSearchParams;
    const headers = { accept: 'application/json', ...(req.body !== undefined && !form ? { 'content-type': 'application/json' } : {}), ...req.headers };
    const body = req.body === undefined ? undefined : form ? (req.body as URLSearchParams).toString() : JSON.stringify(req.body);
    if (form) headers['content-type'] = 'application/x-www-form-urlencoded';

    for (let attempt = 1; ; attempt++) {
      let res: Response;
      try {
        res = await this.fetch(url.toString(), { method: req.method ?? 'GET', headers, body, signal: AbortSignal.timeout(this.timeoutMs) });
      } catch (err) {
        if (attempt >= this.maxAttempts) throw new IntegrationError(this.provider, 'unavailable', err instanceof Error ? err.name : undefined);
        await this.sleep(this.backoff(attempt));
        continue;
      }
      if (res.ok) {
        const text = await res.text();
        return (text ? JSON.parse(text) : undefined) as T;
      }
      const wait = retryAfterMs(res.headers.get('retry-after'));
      if (RETRYABLE.has(res.status) && attempt < this.maxAttempts && (wait ?? 0) <= this.maxRetryAfterMs) {
        await res.body?.cancel();
        await this.sleep(wait ?? this.backoff(attempt));
        continue;
      }
      throw new IntegrationError(this.provider, kindFromStatus(res.status), await errorCode(res), res.status);
    }
  }

  private backoff(attempt: number): number {
    const base = Math.min(500 * 2 ** (attempt - 1), 8_000);
    return base / 2 + Math.random() * (base / 2);
  }
}

function retryAfterMs(header: string | null): number | undefined {
  if (!header) return undefined;
  const s = Number(header);
  if (Number.isFinite(s)) return Math.max(0, s * 1000);
  const at = Date.parse(header);
  return Number.isNaN(at) ? undefined : Math.max(0, at - Date.now());
}

/** Short provider error code only (e.g. invalid_grant), never the whole body. */
async function errorCode(res: Response): Promise<string | undefined> {
  try {
    const j = (await res.json()) as { error?: string | { status?: string; details?: { reason?: string }[] }; code?: string };
    // Google puts the precise cause (SERVICE_DISABLED, ACCESS_TOKEN_SCOPE_INSUFFICIENT…) in ErrorInfo.reason.
    const code = typeof j.error === 'string' ? j.error : (j.error?.details?.find((d) => d.reason)?.reason ?? j.error?.status ?? j.code);
    return code && /^[\w.-]{1,64}$/.test(code) ? code : undefined;
  } catch {
    return undefined;
  }
}

/** Collects every page of a cursor-paginated API, with a hard page cap against runaway loops. */
export async function collectPages<T>(page: (cursor?: string) => Promise<{ items: T[]; next?: string }>, maxPages = 50): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < maxPages; i++) {
    const r = await page(cursor);
    out.push(...r.items);
    if (!r.next) return out;
    cursor = r.next;
  }
  return out;
}
