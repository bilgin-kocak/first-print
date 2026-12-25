import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useReadings, type Reading } from "../src/readings";

/** An oracle's answer that says when it will change. */
interface Answer {
  text: string;
  until?: bigint;
}
const until = (a: Answer) => a.until;

const NOW = Date.UTC(2026, 11, 28);
const seconds = (s: number) => BigInt(NOW / 1000 + s);
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const ok = (value: Answer): Reading<Answer> => ({ state: "ok", value });
const unread = { state: "failed", why: "the network gave no clear answer" };

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Asks one question whose answers come from `ask`. */
function reading(ask: () => Promise<Answer>) {
  const calls = { status: ask };
  const { result, unmount } = renderHook(() => useReadings(calls, until)("status"));
  return { now: () => result.current, unmount };
}

describe("useReadings", () => {
  it("asks again once an answer is due to change, until it has", async () => {
    const proposed = { text: "Proposed", until: seconds(60) };
    const ask = vi
      .fn<() => Promise<Answer>>()
      .mockResolvedValue({ text: "Final" })
      .mockResolvedValueOnce(proposed)
      .mockResolvedValueOnce(proposed);
    const { now } = reading(ask);
    expect(now()).toEqual({ state: "loading" });
    await pass(0);
    expect(now()).toEqual(ok(proposed));

    await pass(60_000);
    expect(ask).toHaveBeenCalledTimes(1);
    // The node is a ledger behind at first.
    await pass(10_000);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(now()).toEqual(ok(proposed));
    await pass(10_000);
    expect(now()).toEqual(ok({ text: "Final" }));

    await pass(3_600_000);
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it("keeps the last answer when a later try gets none, and goes on asking", async () => {
    const proposed = { text: "Proposed", until: seconds(1) };
    const ask = vi
      .fn<() => Promise<Answer>>()
      .mockResolvedValue({ text: "Final" })
      .mockResolvedValueOnce(proposed)
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { now } = reading(ask);
    await pass(11_000);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(now()).toEqual(ok(proposed));
    await pass(10_000);
    expect(now()).toEqual(ok({ text: "Final" }));
  });

  it("says that there is no answer if the first try gets none", async () => {
    const ask = vi.fn(() => Promise.reject(new TypeError("Failed to fetch")));
    const { now } = reading(ask);
    await pass(3_600_000);
    expect(now()).toEqual(unread);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("stops asking when nobody looks any more, or the change is days away", async () => {
    const soon = vi.fn(async () => ({ text: "Proposed", until: seconds(5) }));
    const { unmount } = reading(soon);
    await pass(0);
    unmount();
    const later = vi.fn(async () => ({ text: "Proposed", until: seconds(3 * 86_400) }));
    reading(later);
    await pass(4 * 86_400_000);
    expect(soon).toHaveBeenCalledTimes(1);
    expect(later).toHaveBeenCalledTimes(1);
  });
});
