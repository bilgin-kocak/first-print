/**
 * Small fetch helpers with timeouts and bounded retries (network errors and 5xx/429 only). An answer
 * is read to its end first, so both also cover a body that stalls or breaks off.
 */

export interface FetchOptions {
  retries?: number;
  timeoutMs?: number;
  headers?: Record<string, string>;
  method?: "GET" | "HEAD";
}

export class HttpError extends Error {
  constructor(
    readonly url: string,
    readonly status: number,
    body: string,
  ) {
    super(`HTTP ${status} for ${url}: ${body.slice(0, 200)}`);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fetchWithRetry(url: string, opts: FetchOptions = {}): Promise<Response> {
  const retries = opts.retries ?? 3;
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 30_000);
    try {
      const res = await fetch(url, {
        method: opts.method,
        headers: opts.headers,
        signal: controller.signal,
      });
      const body = await res.arrayBuffer();
      const { status, statusText, headers } = res;
      if (status !== 429 && status < 500)
        return new Response(body.byteLength > 0 ? body : null, { status, statusText, headers });
      lastError = new HttpError(url, status, new TextDecoder().decode(body));
    } catch (e) {
      lastError = e;
    } finally {
      clearTimeout(timer);
    }
    if (attempt < retries) await sleep(1000 * 2 ** attempt);
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export async function fetchJson<T>(url: string, opts: FetchOptions = {}): Promise<T> {
  const res = await fetchWithRetry(url, {
    ...opts,
    headers: { Accept: "application/json", ...opts.headers },
  });
  if (!res.ok) throw new HttpError(url, res.status, await res.text());
  return (await res.json()) as T;
}
