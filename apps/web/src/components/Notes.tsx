import { useEffect, useMemo, useState } from "react";
import { readNote } from "../chain";
import { REPO_URL, explorer } from "../config";
import { GDP, LABEL_NAMES, periodName, scaled, xlm, type Deployment, type NoteRecord } from "../data";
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

/** Two notes issued by the demo run with the same terms except the policy: what the choice is worth. */
export function Notes({ deployments }: { deployments: readonly Deployment[] }) {
  const [principal, setPrincipal] = useState(1_000_000);
  const d = deployments.find((x) => x.notes?.some((n) => n.pay));
  const notes = useMemo(() => (d?.notes ?? []).flatMap((n) => (n.pay ? [{ ...n, pay: n.pay }] : [])), [d]);
  const readings = useCoupons(d, notes);
  if (!d || notes.length === 0) return null;

  const ex = explorer(d);
  // The run recorded what each note paid, so an unreachable RPC doesn't empty the section.
  const rates = notes.map((n, i) => (readings[i]?.state === "ok" ? readings[i].bps : n.pay.coupon_bps));
  const failed = readings.find((r) => r.state === "error");
  const most = Math.max(...rates);
  const gap = coupon(principal, most - Math.min(...rates));
  const [first] = notes;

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
            <div key={n.id} className={`coupon ${n.policy === "FirstPrint" ? "coupon-first" : "coupon-second"}`} role="group" aria-label={`Note on ${n.policy}`}>
              <p className="coupon-name">
                <strong>{LABEL_NAMES[n.pay.answer.label] ?? n.pay.answer.label}</strong> <code>{n.policy}</code>
              </p>
              <div className="coupon-track">
                <div className="coupon-bar" style={{ width: `${(rates[i]! / most) * 100}%` }}>
                  <span className="coupon-base" style={{ width: `${(n.base_bps / rates[i]!) * 100}%` }}>
                    <span aria-hidden="true">{percent(n.base_bps)} fixed</span>
                  </span>
                  <span className="coupon-growth">
                    <strong>{usd(coupon(principal, rates[i]!))}</strong>
                  </span>
                </div>
                {rates[i]! < most && <span className="coupon-gap" aria-hidden="true">{usd(coupon(principal, most - rates[i]!))} less</span>}
              </div>
              <p className="coupon-sum">
                {percent(rates[i]!)} <span>= {percent(n.base_bps)} + {scaled(n.pay.answer.value, GDP.scale)}%</span>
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
        <p className="note-gap" role="status">
          The choice of estimate alone moves the coupon by {usd(gap)}.
        </p>
        <p className="quiet">
          {failed?.state === "error"
            ? `The notes couldn’t be read just now (${failed.error}); these are the rates the demo run recorded.`
            : "The rates are read from the two contracts on testnet. The dollar amounts apply them to the note size you pick."}{" "}
          <Ext href={`${REPO_URL}/blob/main/examples/note/src/lib.rs`}>Contract source</Ext>
        </p>
      </div>
    </section>
  );
}
