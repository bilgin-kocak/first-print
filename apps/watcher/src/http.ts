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

/** A server didn't give us what we asked it for. It may the next time. */
export class FetchError extends Error {
  constructor(
    readonly url: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

/** It answered, but not with the document. */
export class HttpError extends FetchError {
  constructor(
    url: string,
    readonly status: number,
    body = "",
  ) {
    super(url, `HTTP ${status} for ${url}${body && `: ${body.slice(0, 200)}`}`);
  }
}

/** Node only says "fetch failed" and keeps the reason, such as a name it can't resolve, inside. */
const reasonOf = (e: unknown): string => {
  const { message, cause } = e as Error;
  return cause instanceof Error ? cause.message : message;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fetchWithRetry(url: string, opts: FetchOptions = {}): Promise<Response> {
  const { retries = 3, timeoutMs = 30_000 } = opts;
  let failure: FetchError | undefined;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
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
      failure = new HttpError(url, status, new TextDecoder().decode(body));
    } catch (e) {
      const why = controller.signal.aborted ? `not within ${timeoutMs / 1000} s` : reasonOf(e);
      failure = new FetchError(url, `no answer from ${url}: ${why}`, { cause: e });
    } finally {
      clearTimeout(timer);
    }
    if (attempt < retries) await sleep(1000 * 2 ** attempt);
  }
  throw failure!;
}

export async function fetchJson<T>(url: string, opts: FetchOptions = {}): Promise<T> {
  const res = await fetchWithRetry(url, {
    ...opts,
    headers: { Accept: "application/json", ...opts.headers },
  });
  if (!res.ok) throw new HttpError(url, res.status, await res.text());
  return (await res.json()) as T;
}
