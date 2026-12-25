import { useMemo, useState } from "react";
import { readCoupon } from "../chain";
import { REPO_URL, explorer } from "../config";
import { GDP, LABEL_NAMES, periodName, scaled, xlm, type Deployment, type NoteRecord, type SwapRecord } from "../data";
import { useReadings } from "../readings";
import { ruleName } from "./Markets";
import { Ext } from "./ui";

const PRINCIPALS = [100_000, 1_000_000, 10_000_000];
const usd = (n: number) => `$${n.toLocaleString("en-US")}`;
const percent = (bps: number) => `${(bps / 100).toFixed(2)}%`;
const coupon = (principal: number, bps: number) => (principal * bps) / 10_000;

type PaidNote = NoteRecord & { pay: NonNullable<NoteRecord["pay"]> };

export const paidNotes = (d: Deployment | undefined): PaidNote[] => (d?.notes ?? []).flatMap((n) => (n.pay ? [{ ...n, pay: n.pay }] : []));

/** The run's swap between the same two answers, when it paid exactly what the first note is short of. */
export function closingSwap(d: Deployment, [first, second]: readonly PaidNote[]): Required<SwapRecord> | undefined {
  if (!first || !second) return undefined;
  const swap = d.swaps?.find((s) => s.period === first.period && s.from === first.policy && s.to === second.policy);
  if (!swap?.settle || BigInt(first.pay.amount) + BigInt(swap.settle.amount) !== BigInt(second.pay.amount)) return undefined;
  return { ...swap, settle: swap.settle };
}

/** What each side of a swap pays in when it opens: the most it can lose. */
const deposit = (s: SwapRecord) => (BigInt(s.notional) * BigInt(s.cap_bps)) / 10_000n;

/** "FirstPrint" → "the first print", as it stands in a sentence. */
const inWords = (policy: string) => `the ${ruleName(policy).toLowerCase()}`;

/** Two notes issued by the demo run with the same terms except the policy: what the choice is worth. */
export function Notes({ deployments }: { deployments: readonly Deployment[] }) {
  const [principal, setPrincipal] = useState(1_000_000);
  const d = deployments.find((x) => x.notes?.some((n) => n.pay));
  const notes = useMemo(() => paidNotes(d), [d]);
  // Each note's own contract works out its coupon.
  const read = useReadings(useMemo(() => d && Object.fromEntries(notes.map((n) => [n.id, () => readCoupon(d, n.id)])), [d, notes]));
  if (!d || notes.length === 0) return null;

  const ex = explorer(d);
  const readings = notes.map((n) => read(n.id));
  // The run recorded what each note paid, so an unreachable RPC doesn't empty the section.
  const rates = notes.map((n, i) => (readings[i]!.state === "ok" ? readings[i]!.value : n.pay.coupon_bps));
  const source = readings.every((r) => r.state === "ok")
    ? `The rates are read from the two contracts on ${d.network}.`
    : `These are the rates the demo run recorded.${readings.some((r) => r.state === "failed") ? " The two contracts couldn’t be read just now." : ""}`;
  const most = Math.max(...rates);
  const gap = coupon(principal, most - Math.min(...rates));
  const [first, second] = notes;
  const swap = closingSwap(d, notes);

  return (
    <section id="note" className="band" aria-labelledby="note-h">
      <div className="wrap">
        <div className="say">
          <h2 id="note-h">One note, two coupons</h2>
          <p>
            Both notes below pay {percent(first!.base_bps)} plus {periodName(first!.period)} GDP growth. Issuer, holder and terms are
            the same. Only the estimate that sets the coupon differs, and that was fixed before any figure was on chain.
          </p>
        </div>
        <div className="note-size">
          <span id="note-principal">On a note of</span>
          <div className="segments" role="group" aria-labelledby="note-principal">
            {PRINCIPALS.map((p) => (
              <button key={p} type="button" aria-pressed={p === principal} onClick={() => setPrincipal(p)}>
                {usd(p)}
              </button>
            ))}
          </div>
        </div>
        <div className="coupons">
          {notes.map((n, i) => (
            <div key={n.id} className={`coupon ${n.policy === "FirstPrint" ? "coupon-first" : "coupon-second"}`} role="group" aria-label={`Note on ${inWords(n.policy)}`}>
              <p className="coupon-name">
                <strong>Pays on {inWords(n.policy)}</strong>
                {n.policy === "FirstPrint" && <span> {(LABEL_NAMES[n.pay.answer.label] ?? n.pay.answer.label).toLowerCase()}</span>}
              </p>
              <div className="coupon-track">
                <div className="coupon-bar" style={{ width: `${(rates[i]! / most) * 100}%` }}>
                  <span className="coupon-base" style={{ width: `${(n.base_bps / rates[i]!) * 100}%` }}>
                    <span aria-hidden="true">{percent(n.base_bps)} fixed</span>
                  </span>
                  <span className="coupon-growth">{scaled(n.pay.answer.value, GDP.scale)}% growth</span>
                </div>
                {swap && n === first && most - rates[i]! === swap.settle.revision_bps ? (
                  <span className="coupon-swap" aria-hidden="true">
                    <strong>+{usd(coupon(principal, swap.settle.revision_bps))}</strong> with a swap
                  </span>
                ) : (
                  rates[i]! < most && <span className="coupon-gap" aria-hidden="true">{usd(coupon(principal, most - rates[i]!))} less</span>
                )}
              </div>
              <p className="coupon-sum">
                <span>{percent(rates[i]!)}</span> <span>= {percent(n.base_bps)} + {scaled(n.pay.answer.value, GDP.scale)}%</span>{" "}
                <strong>{usd(coupon(principal, rates[i]!))}</strong>
              </p>
              <p className="quiet links">
                <Ext href={ex.tx(n.pay.tx)}>
                  Paid {xlm(n.pay.amount)} XLM on a {xlm(n.principal)} XLM note
                </Ext>
                <Ext href={ex.contract(n.id)}>Note contract</Ext>
              </p>
            </div>
          ))}
        </div>
        <div className="note-after">
          <div>
            <p className="note-gap" role="status">
              The choice of estimate alone moves the coupon by {usd(gap)}.
            </p>
            <p className="quiet">
              {source} The dollar amounts apply them to the note size you pick.{" "}
              <Ext href={`${REPO_URL}/blob/main/examples/note/src/lib.rs`}>Note source</Ext>
            </p>
          </div>
          {swap && (
            <div id="swap">
              <h3>A swap pays exactly that difference</h3>
              <p>
                The same two parties opened a swap from {inWords(swap.from)} to {inWords(swap.to)}. Each paid in {xlm(deposit(swap))}{" "}
                XLM, the most it could lose, and the holder got {xlm(deposit(swap) + BigInt(swap.settle.amount))} back. So the first
                note and the swap paid what the second note did:
              </p>
              <p className="payouts">
                <span className="payout-first">
                  {xlm(first!.pay.amount)} <Ext href={ex.tx(first!.pay.tx)}>First note</Ext>
                </span>{" "}
                <i>+</i>{" "}
                <span className="payout-swap">
                  {xlm(swap.settle.amount)} <Ext href={ex.tx(swap.settle.tx)}>Swap</Ext>
                </span>{" "}
                <i>=</i>{" "}
                <span className="payout-second">
                  {xlm(second!.pay.amount)} XLM <Ext href={ex.tx(second!.pay.tx)}>Second note</Ext>
                </span>
              </p>
              <p className="quiet links">
                <Ext href={d.contracts?.swap && ex.contract(d.contracts.swap.id)}>Swap contract</Ext>
                <Ext href={`${REPO_URL}/blob/main/examples/swap/src/lib.rs`}>Swap source</Ext>
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
