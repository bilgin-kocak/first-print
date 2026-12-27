import { useEffect, useMemo, useRef } from "react";
import { COVER } from "../buy-cover";
import { useNow } from "../clock";
import { explorer } from "../config";
import { coverChain, type CoverChain } from "../cover-chain";
import type { Standing } from "../covered";
import type { Deployment } from "../data";
import { monthDay, span, utc, xlm } from "../format";
import { knownValues, yesNo } from "../question";
import { owedOn, useStanding, type SeenOffer } from "../standing-cover";
import { useTestAccount } from "../test-account";
import { AccountNote } from "./AccountNote";
import { Button, Ext, useHandover } from "./ui";

/** What an account has bought, and what became of it. */
export function holdingOf({ offer, mine }: SeenOffer, due: string): string {
  if (!offer || !mine?.amount) return "";
  const has = `${xlm(mine.amount)} XLM of cover for ${xlm(mine.premium)} XLM`;
  switch (offer.outcome.tag) {
    case "Open":
      return `You have ${has}. Come back after ${due} to see if it pays.`;
    case "Changed":
      return mine.paid
        ? `The answer changed, and the contract paid you ${xlm(mine.amount)} XLM.`
        : `You had ${has}, and the answer changed.`;
    case "Stood":
      return `You had ${has}. The answer stood, so the price went to the writer.`;
    case "Refund":
      return mine.paid
        ? `A figure was missing, and you have your ${xlm(mine.premium)} XLM back.`
        : `You had ${has}. A figure is missing, so you get the price back.`;
  }
}

/** Who stands behind a figure that no agency posts a hash for. */
function Vouched({ deployment: d }: { deployment: Deployment }) {
  const keys = d.attestors;
  if (!keys) return null;
  const { challenge_window: window } = d.contracts.oracle;
  return (
    <li>
      <strong>Jobs figures are attested-only</strong> The labor bureau posts no hash.{" "}
      {keys.threshold} of our {keys.public_keys_hex.length} keys must sign each figure, read from
      the St. Louis Fed’s <Ext href="https://alfred.stlouisfed.org/series?seid=PAYEMS">archive</Ext>
      . Then anyone can challenge it for {span(window)} before it counts.
    </li>
  );
}

/** Cover on a figure that hasn't been revised yet. It pays by itself when the revisions are out. */
export function StandingCover({
  deployment,
  standing,
  onSoldOut,
  now: fixed,
  chainFor = coverChain,
}: {
  deployment: Deployment;
  standing: Standing;
  /** Tells the page whether anything is left to buy. */
  onSoldOut?: (soldOut: boolean) => void;
  /** Tests stop the clock and pass a cover contract in memory. */
  now?: number;
  chainFor?: (d: Deployment) => CoverChain;
}) {
  const clock = Number(useNow());
  const now = fixed ?? clock;
  const { record, figure, first, question, revisions } = standing;
  const chain = useMemo(() => chainFor(deployment), [chainFor, deployment]);
  const box = useRef<HTMLDivElement>(null);
  const visitor = useTestAccount();
  const { seen, work, told, buy, settle, collect } = useStanding(chain, record.id, visitor, box);
  const { around, to } = useHandover<HTMLParagraphElement>();

  const ex = explorer(deployment);
  const { offer } = seen;
  const busy = work !== undefined;
  const soldOut = offer !== undefined && BigInt(record.limit) - offer.sold < COVER;
  const selling =
    now < record.sales_close_at && !soldOut && (!offer || offer.outcome.tag === "Open");
  useEffect(() => onSoldOut?.(soldOut), [onSoldOut, soldOut]);
  const price = xlm((COVER * BigInt(record.price_bps)) / 10_000n);
  const [next, last] = [revisions[0]!, revisions.at(-1)!];
  const isOut = (r: Standing["revisions"][number]) => Date.parse(r.releasedAt) <= now * 1000;
  const due = owedOn(seen);
  const coming = revisions.find((r) => !isOut(r)) ?? last;
  const holding = holdingOf(seen, monthDay(coming.releasedAt));
  const { bucket } = question;
  // The figures that have come since, once the page is built with them.
  const later = knownValues(deployment, figure.series, record.period)
    .filter((v) => revisions.some((r) => r.label === v.label))
    .map((v) => `${figure.value(v.value)} (${yesNo(v.value > question.above)})`);

  return (
    <div id="cover-next" className="standing" ref={box}>
      <div className="open">
        <div>
          <h3>{record.question}</h3>
          <p>
            The first figure was <strong>{figure.value(first.value)}</strong>, so Kalshi paid{" "}
            <strong>{question.paid}</strong>.{" "}
            {later.length > 0 ? (
              <>Since then the US has published {later.join(" and ")}.</>
            ) : (
              <>
                The US revises it on <strong>{monthDay(next.releasedAt)}</strong> and again on{" "}
                <strong>{monthDay(last.releasedAt)}</strong>. If either figure says{" "}
                {yesNo(question.paid === "NO")}, a contract pays you{" "}
                <strong>{xlm(COVER)} XLM</strong>.
              </>
            )}
          </p>
        </div>
        <div {...around}>
          {selling ? (
            <Button off={busy} onClick={buy}>
              Buy {xlm(COVER)} XLM of cover for {price} XLM
            </Button>
          ) : due > 0n ? (
            <Button off={busy} onClick={collect}>
              Collect {xlm(due)} XLM
            </Button>
          ) : offer?.outcome.tag === "Open" && isOut(next) ? (
            <Button className="button button-line" off={busy} onClick={settle}>
              Settle it, as anyone can
            </Button>
          ) : null}
          <p className="open-note" role="status" {...to}>
            {work ?? (
              <>
                {told && (told.bad || !holding) && (
                  <span className={told.bad ? "is-bad" : undefined}>{told.text}</span>
                )}{" "}
                {holding ||
                  (!told &&
                    selling &&
                    "Test XLM only, worth nothing. You don’t need a wallet: the browser makes and keeps a test account.")}{" "}
                {told?.tx && ex.tx(told.tx) && <Ext href={ex.tx(told.tx)}>See it on testnet</Ext>}
                {seen.failed && !told && " The contract couldn’t be read just now."}
              </>
            )}
          </p>
        </div>
      </div>
      <ul className="next-facts">
        <li>
          <strong>
            {now >= record.sales_close_at
              ? "Sales are closed"
              : soldOut
                ? "All of this cover is sold"
                : `Sales close in ${span(record.sales_close_at - now)}`}
          </strong>{" "}
          {soldOut
            ? `The first revision comes on ${monthDay(next.releasedAt)}.`
            : `${utc(record.sales_close_at)}, a minute before the first revision.`}{" "}
          If the answer changes then, it pays then. If not, it waits for {monthDay(last.releasedAt)}
          .
        </li>
        <li>
          <strong>Why it costs {price} XLM</strong> {bucket.changed} of {bucket.asked} answers this
          close to the line changed after Kalshi had paid them. That is history and no forecast.
        </li>
        <li>
          <strong>The money is there already</strong> We paid {xlm(record.limit)} XLM into the
          contract before the first sale.{" "}
          {offer &&
            (offer.sold > 0n
              ? `So far ${xlm(offer.sold)} XLM of cover is sold, our own tests included.`
              : "Nobody has bought any yet.")}
        </li>
        <Vouched deployment={deployment} />
      </ul>
      {visitor.account && (
        <AccountNote account={visitor.account} part="cover-next" href={ex.account} />
      )}
    </div>
  );
}
