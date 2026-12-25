/**
 * Asks the network while the page is open, and keeps each answer under the question it belongs to.
 */
import { useEffect, useState } from "react";
import { trouble } from "./trouble";

/** What a contract or Horizon answered. `why` says in words why there is no answer. */
export type Reading<T> =
  { state: "loading" } | { state: "ok"; value: T } | { state: "failed"; why: string };

const LOADING = { state: "loading" } as const;

/**
 * Asks every question in `calls` and returns what is known about each. A new `calls` is asked
 * again, so memoize it. What was read for one question is never shown for another.
 */
export function useReadings<T>(
  calls: Readonly<Record<string, () => Promise<T>>> | undefined,
): (question: string | number) => Reading<T> {
  const [known, setKnown] = useState<Record<string, Reading<T>>>({});
  useEffect(() => {
    let live = true;
    for (const [question, call] of Object.entries(calls ?? {})) {
      const put = (r: Reading<T>) => live && setKnown((old) => ({ ...old, [question]: r }));
      call().then(
        (value) => put({ state: "ok", value }),
        (e: unknown) => put({ state: "failed", why: trouble(e) }),
      );
    }
    return () => {
      live = false;
    };
  }, [calls]);
  return (question) => known[question] ?? LOADING;
}
