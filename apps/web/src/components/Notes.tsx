import { useEffect, useMemo, useState } from "react";
import { readNote } from "../chain";
import { REPO_URL, explorer } from "../config";
import { GDP, LABEL_NAMES, periodName, scaled, xlm, type Deployment, type NoteRecord, type SwapRecord } from "../data";
import { ruleName } from "./Markets";
import { Ext } from "./ui";

const PRINCIPALS = [100_000, 1_000_000, 10_000_000];
const usd = (n: number) => `$${n.toLocaleString("en-US")}`;
const percent = (bps: number) => `${(bps / 100).toFixed(2)}%`;
const coupon = (principal: number, bps: number) => (principal * bps) / 10_000;

type PaidNote = NoteRecord & { pay: NonNullable<NoteRecord["pay"]> };
type Reading = { state: "loading" } | { state: "ok"; bps: number } | { state: "error"; error: string };

/** Asks each note's own contract for its coupon. */
function useCoupons(d: Deployment | undefined, notes: readonly PaidNote[]): Reading[] {
  const [readings, setReadings] = useState<Record<string, Reading>>({});
  useEffect(() => {
    if (!d) return;
    let live = true;
    const done = (id: string, r: Reading) => live && setReadings((all) => ({ ...all, [id]: r }));
    for (const n of notes) {
      readNote(d, n.id).then(
        (r) => done(n.id, { state: "ok", bps: Number(r.couponBps) }),
        (e: Error) => done(n.id, { state: "error", error: e.message }),
      );
    }
    return () => {
      live = false;
    };
  }, [d, notes]);
  return notes.map((n) => readings[n.id] ?? { state: "loading" });
}

export const paidNotes = (d: Deployment | undefined): PaidNote[] => (d?.notes ?? []).flatMap((n) => (n.pay ? [{ ...n, pay: n.pay }] : []));

/** The run's swap between the same two answers, when it paid exactly what the first note is short of. */
export function closingSwap(d: Deployment, [first, second]: readonly PaidNote[]): Required<SwapRecord> | undefined {
  if (!first || !second) return undefined;
  const swap = d.swaps?.find((s) => s.period === first.period && s.from === first.policy && s.to === second.policy);
  if (!swap?.settle || BigInt(first.pay.amount) + BigInt(swap.settle.amount) !== BigInt(second.pay.amount)) return undefined;
  return { ...swap, settle: swap.settle };
}

/** "FirstPrint" → "the first print", as it stands in a sentence. */
const inWords = (policy: string) => `the ${ruleName(policy).toLowerCase()}`;

/** Two notes issued by the demo run with the same terms except the policy: what the choice is worth. */
export function Notes({ deployments }: { deployments: readonly Deployment[] }) {
  const [principal, setPrincipal] = useState(1_000_000);
  const d = deployments.find((x) => x.notes?.some((n) => n.pay));
  const notes = useMemo(() => paidNotes(d), [d]);
  const readings = useCoupons(d, notes);
  if (!d || notes.length === 0) return null;

  const ex = explorer(d);
  // The run recorded what each note paid, so an unreachable RPC doesn't empty the section.
  const rates = notes.map((n, i) => (readings[i]?.state === "ok" ? readings[i].bps : n.pay.coupon_bps));
  const failed = readings.find((r) => r.state === "error");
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
          <div className="segments" role="radiogroup" aria-labelledby="note-principal">
            {PRINCIPALS.map((p) => (
              <button key={p} type="button" role="radio" aria-checked={p === principal} onClick={() => setPrincipal(p)}>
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
              {failed?.state === "error"
                ? `The notes couldn’t be read just now (${failed.error}); these are the rates the demo run recorded.`
                : "The rates are read from the two contracts on testnet. The dollar amounts apply them to the note size you pick."}{" "}
              <Ext href={`${REPO_URL}/blob/main/examples/note/src/lib.rs`}>Note source</Ext>
            </p>
          </div>
          {swap && (
            <div id="swap">
              <h3>A swap pays exactly that difference</h3>
              <p>
                The same two parties opened a swap from {inWords(swap.from)} to {inWords(swap.to)}, and each paid in the most it
                could lose. On {xlm(swap.notional)} XLM it paid the holder {xlm(swap.settle.amount)} XLM, so the first note and
                the swap paid what the second note did: {xlm(first!.pay.amount)} + {xlm(swap.settle.amount)} ={" "}
                {xlm(second!.pay.amount)} XLM.
              </p>
              <p className="quiet links">
                <Ext href={ex.tx(swap.settle.tx)}>Swap settled</Ext>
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
