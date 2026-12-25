/**
 * Asks the network while the page is open, and keeps each answer under the question it belongs to.
 */
import { useEffect, useState } from "react";
import { trouble } from "./trouble";

/** What a contract or Horizon answered. `why` says in words why there is no answer. */
export type Reading<T> =
  { state: "loading" } | { state: "ok"; value: T } | { state: "failed"; why: string };

const LOADING = { state: "loading" } as const;

/** How long after an answer should have changed it is asked for again, and how often. */
const AGAIN_MS = 10_000;
/** A change further away isn't waited for. */
const DAY_MS = 86_400_000;

/**
 * Asks every question in `calls` and returns what is known about each. A new `calls` is asked
 * again, so memoize it. What was read for one question is never shown for another. `changes` says
 * when an answer will change by itself, in unix seconds. From then on the question is asked again
 * until the answer has changed, and the last one stays. Define it outside the component.
 */
export function useReadings<T>(
  calls: Readonly<Record<string, () => Promise<T>>> | undefined,
  changes?: (answer: T) => bigint | undefined,
): (question: string | number) => Reading<T> {
  const [known, setKnown] = useState<Record<string, Reading<T>>>({});
  useEffect(() => {
    let live = true;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const ask = (question: string, call: () => Promise<T>, before = false) => {
      const put = (r: Reading<T>) => setKnown((old) => ({ ...old, [question]: r }));
      const again = (ms: number) => timers.add(setTimeout(() => ask(question, call, true), ms));
      call().then(
        (value) => {
          if (!live) return;
          put({ state: "ok", value });
          const at = changes?.(value);
          const left = at === undefined ? Infinity : Math.max(0, Number(at) * 1000 - Date.now());
          if (left < DAY_MS) again(left + AGAIN_MS);
        },
        (e: unknown) => {
          if (!live) return;
          if (before) again(AGAIN_MS);
          else put({ state: "failed", why: trouble(e) });
        },
      );
    };
    for (const [question, call] of Object.entries(calls ?? {})) ask(question, call);
    return () => {
      live = false;
      timers.forEach(clearTimeout);
    };
  }, [calls, changes]);
  return (question) => known[question] ?? LOADING;
}
