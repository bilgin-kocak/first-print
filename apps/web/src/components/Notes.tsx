import { useMemo, useState } from "react";
import { readCoupon } from "../chain";
import { REPO_URL, explorer } from "../config";
import { GDP, type Deployment } from "../data";
import { LABEL_NAMES, periodName, ruleName, scaled, xlm } from "../format";
import { closingSwap, deposit, paidNotes } from "../notes";
import { useReadings } from "../readings";
import { Ext, Section, Segments } from "./ui";

const PRINCIPALS = [100_000, 1_000_000, 10_000_000];
const usd = (n: number) => `$${n.toLocaleString("en-US")}`;
const percent = (bps: number) => `${(bps / 100).toFixed(2)}%`;
const coupon = (principal: number, bps: number) => (principal * bps) / 10_000;

/** "FirstPrint" → "the first print", as it stands in a sentence. */
const inWords = (policy: string) => `the ${ruleName(policy).toLowerCase()}`;

/**
 * Two notes issued by the demo run with the same terms except the policy: what the choice is worth.
 */
export function Notes({ deployments }: { deployments: readonly Deployment[] }) {
  const [principal, setPrincipal] = useState(1_000_000);
  const d = deployments.find((x) => x.notes?.some((n) => n.pay));
  const paid = useMemo(() => paidNotes(d), [d]);
  // Each note's own contract works out its coupon.
  const read = useReadings(
    useMemo(
      () => d && Object.fromEntries(paid.map((n) => [n.id, () => readCoupon(d, n.id)])),
      [d, paid],
    ),
  );
  const notes = paid.map((n) => {
    const now = read(n.id);
    // The run recorded what each note paid, so an unreachable RPC doesn't empty the section.
    return { ...n, now, rate: now.state === "ok" ? now.value : n.pay.coupon_bps };
  });
  const [first] = notes;
  if (!d || !first) return null;

  const ex = explorer(d);
  const source = notes.every((n) => n.now.state === "ok")
    ? `The rates are read from the two contracts on ${d.network}.`
    : `These are the rates the demo run recorded.${notes.some((n) => n.now.state === "failed") ? " The two contracts couldn’t be read just now." : ""}`;
  const rates = notes.map((n) => n.rate);
  const most = Math.max(...rates);
  const gap = coupon(principal, most - Math.min(...rates));
  const swap = closingSwap(d, paid);

  return (
    <Section
      id="note"
      title="One note, two coupons"
      say={
        <>
          Both notes below pay {percent(first.base_bps)} plus {periodName(first.period)} GDP growth.
          Issuer, holder and terms are the same. Only the estimate that sets the coupon differs, and
          that was fixed before any figure was on chain.
        </>
      }
    >
      <div className="note-size">
        <span id="note-principal">On a note of</span>
        <Segments
          aria-labelledby="note-principal"
          options={PRINCIPALS}
          chosen={principal}
          name={usd}
          onChoose={setPrincipal}
        />
      </div>
      <div className="coupons">
        {notes.map((n) => (
          <div
            key={n.id}
            className={`coupon ${n.policy === "FirstPrint" ? "coupon-first" : "coupon-second"}`}
            role="group"
            aria-label={`Note on ${inWords(n.policy)}`}
          >
            <p className="coupon-name">
              <strong>Pays on {inWords(n.policy)}</strong>
              {n.policy === "FirstPrint" && (
                <span>
                  {" "}
                  {(LABEL_NAMES[n.pay.answer.label] ?? n.pay.answer.label).toLowerCase()}
                </span>
              )}
            </p>
            <div className="coupon-track">
              <div className="coupon-bar" style={{ width: `${(n.rate / most) * 100}%` }}>
                <span className="coupon-base" style={{ width: `${(n.base_bps / n.rate) * 100}%` }}>
                  <span aria-hidden="true">{percent(n.base_bps)} fixed</span>
                </span>
                <span className="coupon-growth">
                  {scaled(n.pay.answer.value, GDP.scale)}% growth
                </span>
              </div>
              {swap && n === first && most - n.rate === swap.settle.revision_bps ? (
                <span className="coupon-swap" aria-hidden="true">
                  <strong>+{usd(coupon(principal, swap.settle.revision_bps))}</strong> with a swap
                </span>
              ) : (
                n.rate < most && (
                  <span className="coupon-gap" aria-hidden="true">
                    {usd(coupon(principal, most - n.rate))} less
                  </span>
                )
              )}
            </div>
            <p className="coupon-sum">
              <span>{percent(n.rate)}</span>{" "}
              <span>
                = {percent(n.base_bps)} + {scaled(n.pay.answer.value, GDP.scale)}%
              </span>{" "}
              <strong>{usd(coupon(principal, n.rate))}</strong>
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
              The same two parties opened a swap from {inWords(swap.from)} to {inWords(swap.to)}.
              Each paid in {xlm(deposit(swap))} XLM, the most it could lose, and the holder got{" "}
              {xlm(deposit(swap) + BigInt(swap.settle.amount))} back. So the first note and the swap
              paid what the second note did:
            </p>
            <p className="payouts">
              <span className="payout-first">
                {xlm(swap.between[0].pay.amount)}{" "}
                <Ext href={ex.tx(swap.between[0].pay.tx)}>First note</Ext>
              </span>{" "}
              <i>+</i>{" "}
              <span className="payout-swap">
                {xlm(swap.settle.amount)} <Ext href={ex.tx(swap.settle.tx)}>Swap</Ext>
              </span>{" "}
              <i>=</i>{" "}
              <span className="payout-second">
                {xlm(swap.between[1].pay.amount)} XLM{" "}
                <Ext href={ex.tx(swap.between[1].pay.tx)}>Second note</Ext>
              </span>
            </p>
            <p className="quiet links">
              <Ext href={d.contracts.swap && ex.contract(d.contracts.swap.id)}>Swap contract</Ext>
              <Ext href={`${REPO_URL}/blob/main/examples/swap/src/lib.rs`}>Swap source</Ext>
            </p>
          </div>
        )}
      </div>
    </Section>
  );
}
