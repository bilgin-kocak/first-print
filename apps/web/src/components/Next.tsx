import { useMemo, useRef, useState, type CSSProperties } from "react";
import type { Keypair } from "@stellar/stellar-sdk";
import { explorer } from "../config";
import { PAYEMS, type Deployment } from "../data";
import { useDeeds } from "../deeds";
import { monthDay, until, utc, xlm } from "../format";
import {
  accountLink,
  chance,
  fromVisitors,
  gap,
  keptAccount,
  nextPairs,
  startWith,
  type Pair,
} from "../next";
import { marketChain, type MarketChain } from "../open-market";
import { usePools } from "../pools";
import { useTestAccount } from "../test-account";
import { ContestRow } from "./ContestRow";
import { Copy, Ext, Hash, Section, Segments } from "./ui";

/**
 * What to know before betting. `visitors` is what they have staked, and `settled` how many of the
 * two markets have an outcome.
 */
function NextFacts({
  pair,
  visitors,
  settled,
  now,
}: {
  pair: Pair;
  visitors: bigint;
  settled: number;
  now: number;
}) {
  const { note } = pair.figure;
  const [start] = pair.contests[0].record.bets;
  return (
    <ul className="next-facts">
      <li>
        <strong>
          {now < pair.closesAt
            ? `Betting closes in ${until(pair.closesAt - now)}`
            : "Betting is closed"}
        </strong>{" "}
        {utc(pair.closesAt)}, a minute before the first print.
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

/** Which account the page uses, and the link that opens it elsewhere. */
function AccountNote({
  account,
  href,
}: {
  account: Keypair;
  href: (user: string) => string | undefined;
}) {
  const user = account.publicKey();
  // Asked each time, because the browser can delete it.
  const kept = keptAccount()?.publicKey();
  return (
    <p className="next-account">
      {kept === user
        ? "This browser keeps your test account"
        : kept
          ? "This browser keeps another test account. This one came with your link:"
          : "This browser won’t store your test account"}{" "}
      <Ext href={href(user)}>
        <Hash value={user} chars={6} />
      </Ext>
      . {kept === user && "Safari deletes it a week after your last click here. "}Save{" "}
      <a href={accountLink(account)}>the link to it</a> (
      <Copy text={accountLink(account)} label="copy" />){" "}
      {kept ? "to be sure that you can collect" : "before you close this tab, or you can’t collect"}
      . It works on any device, and whoever has it can use the account.
    </p>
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
  const chain = useMemo(
    () => (deployment && pairs.length ? chainFor(deployment) : undefined),
    [deployment, pairs, chainFor],
  );
  const [picked, setPicked] = useState(() => pairs[startWith(pairs, now)]?.figure);
  const pair = pairs.find((p) => p.figure === picked) ?? pairs[0];
  const box = useRef<HTMLElement>(null);
  const visitor = useTestAccount();
  const { seen, look } = usePools(chain, pair, visitor.user, box);
  const deeds = useDeeds(chain, visitor, look);
  if (!deployment || !pair) return null;

  const ex = explorer(deployment);
  const anyOpen = pairs.some((p) => now < p.closesAt);
  const [first, later] = pair.contests;
  const markets = pair.contests.map((c) => seen[c.record.id]?.market);
  const settled = markets.filter((m) => m && m.state.tag !== "Open").length;
  const [onFirst, onLater] = markets;
  /** YES in both markets, in percent, once the contract has given both. */
  const odds = onFirst && onLater ? ([chance(onFirst), chance(onLater)] as const) : undefined;

  return (
    <Section
      id="next"
      title={
        anyOpen ? "Now bet on a number that isn’t out yet" : "One number, a market on each version"
      }
      say={
        <>
          The US publishes each of these figures and revises it a month later.{" "}
          {pair.kalshi ? <Ext href={pair.kalshi}>Kalshi</Ext> : "Kalshi"} takes real money on the
          first version only. Here each version has its own market, on {deployment.network}.{" "}
          {anyOpen
            ? "You don’t need a wallet: your first bet makes a test account in this browser."
            : `Betting has closed.${settled < 2 ? " Once a version is final on the oracle, anyone can settle its market." : ""}`}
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
      <p className="question">{pair.question}</p>

      <div
        className="next-board"
        style={odds && ({ "--first": `${odds[0]}%`, "--later": `${odds[1]}%` } as CSSProperties)}
      >
        {pair.contests.map((c) => (
          <ContestRow
            key={c.record.id}
            contest={c}
            seen={seen[c.record.id] ?? {}}
            user={visitor.user}
            open={now < pair.closesAt}
            out={now * 1000 >= Date.parse(c.releasedAt)}
            slope={odds !== undefined && c === first}
            deeds={deeds}
            href={ex.tx}
          />
        ))}
      </div>
      <p className="next-gap">
        {odds
          ? settled === 0 && gap(odds[0], odds[1], later.version)
          : pair.contests.some((c) => seen[c.record.id]?.failed)
            ? ""
            : "Reading the odds from the two markets…"}
      </p>
      <NextFacts pair={pair} visitors={fromVisitors(pair, seen)} settled={settled} now={now} />
      {visitor.account && <AccountNote account={visitor.account} href={ex.account} />}
    </Section>
  );
}
