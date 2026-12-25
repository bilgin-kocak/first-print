/**
 * The GDP-linked notes and the swap that the demo run settled (examples/note, examples/swap), from
 * its deployment file.
 */
import type { Deployment, NoteRecord, SwapRecord } from "./data";

type PaidNote = NoteRecord & { pay: NonNullable<NoteRecord["pay"]> };

export const paidNotes = (d: Deployment | undefined): PaidNote[] =>
  (d?.notes ?? []).flatMap((n) => (n.pay ? [{ ...n, pay: n.pay }] : []));

/** A settled swap and the two notes whose payouts it sets equal. */
interface ClosingSwap extends Required<SwapRecord> {
  between: readonly [PaidNote, PaidNote];
}

/**
 * The run's swap between the same two answers, when it paid exactly what the first note is short
 * of.
 */
export function closingSwap(
  d: Deployment,
  [first, second]: readonly PaidNote[],
): ClosingSwap | undefined {
  if (!first || !second) return undefined;
  const swap = d.swaps?.find(
    (s) => s.period === first.period && s.from === first.policy && s.to === second.policy,
  );
  if (
    !swap?.settle ||
    BigInt(first.pay.amount) + BigInt(swap.settle.amount) !== BigInt(second.pay.amount)
  )
    return undefined;
  return { ...swap, settle: swap.settle, between: [first, second] };
}

/** What each side of a swap pays in when it opens: the most it can lose. */
export const deposit = (s: SwapRecord): bigint =>
  (BigInt(s.notional) * BigInt(s.cap_bps)) / 10_000n;
