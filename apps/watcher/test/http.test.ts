import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FetchError, HttpError, fetchJson, fetchWithRetry } from "../src/index";

const FILE = "https://bea.test/release.pdf";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type Answer = (signal: AbortSignal) => Response;
/** A server that gives these answers in turn. Returns when each request came, in seconds. */
function serve(...answers: Answer[]) {
  const start = Date.now();
  const asked: number[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: { signal: AbortSignal }) => {
    asked.push((Date.now() - start) / 1000);
    return answers[Math.min(asked.length, answers.length) - 1]!(init.signal);
  });
  return asked;
}
/** The first half of a body, and then what `end` does. */
const half = (end: (c: ReadableStreamDefaultController, signal: AbortSignal) => void) =>
  ((signal) =>
    new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode('{"half":'));
          end(c, signal);
        },
      }),
    )) satisfies Answer;
const whole: Answer = () => new Response('{"half":false}', { headers: { etag: '"v1"' } });

async function run<T>(work: Promise<T>): Promise<T | Error> {
  const done = work.catch((e: Error) => e);
  await vi.runAllTimersAsync();
  return done;
}

describe("fetchWithRetry", () => {
  it("passes on the whole answer: status, headers and body", async () => {
    serve(whole);
    const res = (await run(fetchWithRetry(FILE))) as Response;
    expect([res.status, res.headers.get("etag"), await res.text()]).toEqual([
      200,
      '"v1"',
      '{"half":false}',
    ]);
  });

  it("asks again when the server is overloaded, a little later each time", async () => {
    const asked = serve(
      () => new Response("busy", { status: 503 }),
      () => new Response("slow down", { status: 429 }),
      whole,
    );
    expect(await run(fetchJson(FILE))).toEqual({ half: false });
    expect(asked).toEqual([0, 1, 3]);
  });

  it("asks again when the connection breaks off in the middle of the body", async () => {
    const asked = serve(
      half((c) => c.error(new TypeError("terminated"))),
      whole,
    );
    expect(await run(fetchJson(FILE))).toEqual({ half: false });
    expect(asked).toEqual([0, 1]);
  });

  it("gives up on a body that stalls, and asks again", async () => {
    const asked = serve(
      half((c, signal) => signal.addEventListener("abort", () => c.error(signal.reason))),
      whole,
    );
    expect(await run(fetchJson(FILE, { timeoutMs: 5_000 }))).toEqual({ half: false });
    expect(asked).toEqual([0, 6]);
  });

  it("takes any other status for an answer, also one without a body", async () => {
    const asked = serve(() => new Response(null, { status: 304 }));
    expect(((await run(fetchWithRetry(FILE))) as Response).status).toBe(304);
    serve(() => new Response("gone", { status: 404 }));
    expect(await run(fetchJson(FILE))).toEqual(new HttpError(FILE, 404, "gone"));
    expect(asked).toEqual([0]);
  });

  it("reports the last failure once its tries are used up, and what was behind it", async () => {
    const asked = serve(() => new Response("busy", { status: 503 }));
    const failure = () => run(fetchWithRetry(FILE, { retries: 1, timeoutMs: 5_000 }));
    expect(await failure()).toEqual(new HttpError(FILE, 503, "busy"));
    expect(asked).toEqual([0, 1]);

    const throws = (e: Error) => () => {
      throw e;
    };
    const unknown = new Error("getaddrinfo ENOTFOUND bea.test");
    const messages = [];
    for (const answer of [
      throws(new TypeError("fetch failed", { cause: unknown })),
      throws(new TypeError("terminated")),
      half((c, signal) => signal.addEventListener("abort", () => c.error(signal.reason))),
    ]) {
      serve(answer);
      const e = await failure();
      expect(e).toBeInstanceOf(FetchError);
      messages.push((e as FetchError).message);
    }
    expect(messages).toEqual([
      `no answer from ${FILE}: getaddrinfo ENOTFOUND bea.test`,
      `no answer from ${FILE}: terminated`,
      `no answer from ${FILE}: not within 5 s`,
    ]);
  });
});
