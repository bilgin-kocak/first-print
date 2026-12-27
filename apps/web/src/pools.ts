/**
 * What the market contract says about the two markets on the page, and what the visitor has in
 * them.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { Market, Position } from "@first-print/bindings/market";
import type { MarketChain } from "./market-chain";
import type { Pair } from "./next";

/**
 * How often the pools are read again while the section is on screen, so that a bet from elsewhere
 * shows up.
 */
export const EVERY_MS = 12_000;

/** What the contract last said about one market. */
export interface Seen {
  market?: Market;
  position?: Position;
  /** The account that the position belongs to. */
  of?: string;
  /** The last read got no answer. */
  failed?: boolean;
}

/** Reads these markets now, and what `user` has in them. */
export type Look = (ids: readonly number[], user: string | undefined) => Promise<void>;

export function onScreen(e: Element | null): boolean {
  const at = e?.getBoundingClientRect();
  return (
    document.visibilityState === "visible" &&
    at !== undefined &&
    at.bottom > 0 &&
    at.top < window.innerHeight
  );
}

/**
 * Reads both markets of `pair` at once and then every 12 seconds while `box` is on screen. `look`
 * reads some in between.
 */
export function usePools(
  chain: MarketChain | undefined,
  pair: Pair | undefined,
  user: string | undefined,
  box: RefObject<Element | null>,
): { seen: Readonly<Record<number, Seen>>; look: Look } {
  const [seen, setSeen] = useState<Readonly<Record<number, Seen>>>({});
  /**
   * Reads can come back out of order, so they are counted: an older one never replaces the `newest`
   * that a market has.
   */
  const reads = useRef<{ asked: number; running: number; newest: Record<number, number> }>({
    asked: 0,
    running: 0,
    newest: {},
  });

  const look = useCallback<Look>(
    async (ids, user) => {
      if (!chain) return;
      const n = ++reads.current.asked;
      reads.current.running++;
      await Promise.all(
        ids.map(async (id) => {
          const put = (s: (old: Seen) => Seen) => {
            if (n < (reads.current.newest[id] ?? 0)) return;
            reads.current.newest[id] = n;
            setSeen((all) => ({ ...all, [id]: s(all[id] ?? {}) }));
          };
          try {
            const [market, position] = await Promise.all([
              chain.market(BigInt(id)),
              user ? chain.position(BigInt(id), user) : undefined,
            ]);
            put(() => ({ market, position, of: user }));
          } catch (e) {
            console.warn(e);
            put((old) => ({ ...old, failed: true }));
          }
        }),
      );
      reads.current.running--;
    },
    [chain],
  );

  useEffect(() => {
    if (!pair) return;
    const ids = pair.contests.map((c) => c.record.id);
    void look(ids, user);
    const t = setInterval(() => {
      // With the network down a read takes longer than the interval.
      if (onScreen(box.current) && reads.current.running === 0) void look(ids, user);
    }, EVERY_MS);
    return () => clearInterval(t);
  }, [pair, user, look, box]);

  return { seen, look };
}
