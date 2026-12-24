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
  const gap = coupon(principal, Math.max(...rates) - Math.min(...rates));
  const [first] = notes;

  return (
    <section id="note" aria-labelledby="note-h">
      <h2 id="note-h">What the choice is worth on a GDP-linked note</h2>
      <p className="lede">
        Both notes pay {percent(first!.base_bps)} plus {periodName(first!.period)} GDP growth. They have the same issuer, holder
        and terms, except which estimate sets the coupon, and that was fixed before any figure was on chain.
      </p>
      <div className="card note">
        <div className="ask-row">
          <span id="note-principal">On a note of</span>
          <div className="picker" role="radiogroup" aria-labelledby="note-principal">
            {PRINCIPALS.map((p) => (
              <button key={p} type="button" role="radio" aria-checked={p === principal} onClick={() => setPrincipal(p)}>
                {usd(p)}
              </button>
            ))}
          </div>
        </div>
        <div className="fork-sides">
          {notes.map((n, i) => (
            <div key={n.id} className="side" role="group" aria-label={`Note on ${n.policy}`}>
              <span className="side-name">
                Settles on the {LABEL_NAMES[n.pay.answer.label]?.toLowerCase() ?? n.pay.answer.label}, <code>{n.policy}</code>
              </span>
              <span className="side-value">
                {percent(rates[i]!)}{" "}
                <span className="small muted">
                  = {percent(n.base_bps)} + {scaled(n.pay.answer.value, GDP.scale)}%
                </span>
              </span>
              <span className="side-verdict">{usd(coupon(principal, rates[i]!))}</span>
              <span className="small">
                <Ext href={ex.tx(n.pay.tx)}>
                  Paid {xlm(n.pay.amount)} XLM on a {xlm(n.principal)} XLM note
                </Ext>
              </span>
              <span className="small">
                <Ext href={ex.contract(n.id)}>Note contract</Ext>
              </span>
            </div>
          ))}
        </div>
        <p className="note-gap" role="status">
          The choice of estimate alone moves the coupon by {usd(gap)}.
        </p>
        <p className="muted small">
          {failed?.state === "error"
            ? `The notes couldn't be read just now (${failed.error}); these are the rates the demo run recorded.`
            : "The rates are read from the two contracts on testnet. The dollar amounts apply them to the note size you pick."}{" "}
          <Ext href={`${REPO_URL}/blob/main/examples/note/src/lib.rs`}>Contract source</Ext>
        </p>
      </div>
    </section>
  );
}
