import { useMemo, useRef, useState } from "react";
import { PAYEMS, type Deployment } from "../data";
import { monthDay, span, utc, xlm } from "../format";
import { marketChain, type MarketChain } from "../market-chain";
import { nextPairs, startWith, type Pair } from "../next";
import { Board, type Standing } from "./Board";
import { Ext, Section, Segments } from "./ui";

/** What to know before betting. */
function NextFacts({
  pair,
  visitors,
  settled,
  now,
}: Standing & {
  pair: Pair;
  now: number;
}) {
  const { note } = pair.figure;
  const [start] = pair.contests[0].record.bets;
  return (
    <ul className="next-facts">
      <li>
        <strong>
          {now < pair.closesAt
            ? `Betting closes in ${span(pair.closesAt - now)}`
            : "Betting is closed"}
        </strong>{" "}
        {utc(pair.closesAt)}, a minute before the first print.
        {now >= pair.closesAt &&
          settled < 2 &&
          " Once a version is final on the oracle, anyone can settle its market."}
      </li>
      <li>
        <strong>Winners share the pool</strong> Every later bet changes what yours pays. Each market
        settles on its own version, and anyone can settle it. If that version never reaches the
        oracle, it refunds everyone a week after the release.
      </li>
      <li>
        <strong>The odds started even</strong> The first {start ? xlm(start.amount) : "0"} XLM on
        each side is ours.{" "}
        {visitors > 0n ? `Visitors have added ${xlm(visitors)} XLM.` : "It is all test money."}
      </li>
      {pair.figure.series === PAYEMS
        ? note && (
            <li>
              <strong>{note.lead}</strong> {note.text}
            </li>
          )
        : settled < 2 && (
            <li>
              <strong>These two may refund</strong> From January, BEA publishes this release only as
              a web page, and it isn’t known what the Commerce Department will hash. Without a hash
              that matches BEA’s file, nothing is recorded.
            </li>
          )}
    </ul>
  );
}

/** Two markets on one coming figure: one pays on the first print, the other on the next version. */
export function Next({
  deployment,
  now: clock,
  chainFor = marketChain,
}: {
  deployment?: Deployment;
  now: bigint;
  chainFor?: (d: Deployment) => MarketChain;
}) {
  const now = Number(clock);
  const pairs = useMemo(() => (deployment ? nextPairs(deployment) : []), [deployment]);
  const [picked, setPicked] = useState(() => pairs[startWith(pairs, now)]?.figure);
  const pair = pairs.find((p) => p.figure === picked) ?? pairs[0];
  const box = useRef<HTMLElement>(null);
  if (!deployment || !pair) return null;
  const anyOpen = pairs.some((p) => now < p.closesAt);

  return (
    <Section
      id="next"
      title={
        anyOpen ? "Bet on the next jobs and GDP figures" : "One number, a market on each version"
      }
      say={
        <>
          The US publishes each of these figures and revises it a month later.{" "}
          {pair.kalshi ? <Ext href={pair.kalshi}>Kalshi</Ext> : "Kalshi"} takes real money on the
          first version only. Here each version has its own market, on {deployment.network}.{" "}
          {anyOpen
            ? "You don’t need a wallet: your first bet makes a test account in this browser."
            : "Betting has closed."}
        </>
      }
      ref={box}
    >
      <Segments
        aria-label="Figure"
        options={pairs}
        chosen={pair}
        name={(p) => `${p.figure.name}, ${monthDay(p.contests[0].releasedAt)}`}
        onChoose={(p) => setPicked(p.figure)}
      />
      <Board
        deployment={deployment}
        pair={pair}
        now={now}
        part="next"
        chainFor={chainFor}
        box={box}
      >
        {(standing) => <NextFacts pair={pair} now={now} {...standing} />}
      </Board>
    </Section>
  );
}
