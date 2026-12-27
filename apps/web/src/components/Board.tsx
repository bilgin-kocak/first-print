import { useMemo, type CSSProperties, type ReactNode, type RefObject } from "react";
import { explorer } from "../config";
import type { Deployment } from "../data";
import { useDeeds } from "../deeds";
import type { MarketChain } from "../market-chain";
import { chance, fromVisitors, gap, type Pair } from "../next";
import { usePools } from "../pools";
import { useTestAccount, type AccountPart } from "../test-account";
import { AccountNote } from "./AccountNote";
import { ContestRow } from "./ContestRow";

/** What the contract says about the two markets on the board. */
export interface Standing {
  /** What visitors have staked in them. */
  visitors: bigint;
  /** How many of the two have an outcome. */
  settled: number;
}

/**
 * One question under two rules, with a market for each: the odds, the visitor's bets and what
 * became of them.
 */
export function Board({
  deployment,
  pair,
  now,
  part,
  chainFor,
  box,
  children,
}: {
  deployment: Deployment;
  pair: Pair;
  /** Unix seconds. */
  now: number;
  part: AccountPart;
  chainFor: (d: Deployment) => MarketChain;
  /** The section it stands in. Its markets are read again while that is on screen. */
  box: RefObject<HTMLElement | null>;
  /** What to know before betting. */
  children: (standing: Standing) => ReactNode;
}) {
  const chain = useMemo(() => chainFor(deployment), [deployment, chainFor]);
  const visitor = useTestAccount();
  const { seen, look } = usePools(chain, pair, visitor.user, box);
  const deeds = useDeeds(chain, visitor, look);

  const ex = explorer(deployment);
  const [first, later] = pair.contests;
  const markets = pair.contests.map((c) => seen[c.record.id]?.market);
  const settled = markets.filter((m) => m && m.state.tag !== "Open").length;
  const [onFirst, onLater] = markets;
  /** YES in both markets, in percent, once the contract has given both. */
  const odds = onFirst && onLater ? ([chance(onFirst), chance(onLater)] as const) : undefined;

  return (
    <>
      <p className="question">{pair.question}</p>
      <div
        className="next-board"
        style={odds && ({ "--first": `${odds[0]}%`, "--later": `${odds[1]}%` } as CSSProperties)}
      >
        {pair.contests.map((c) => (
          <ContestRow
            key={c.record.id}
            contest={c}
            figure={pair.figure}
            seen={seen[c.record.id] ?? {}}
            user={visitor.user}
            open={now < pair.closesAt}
            due={now >= c.settlesFrom}
            slope={odds !== undefined && c === first}
            deeds={deeds}
            href={ex.tx}
          />
        ))}
      </div>
      <p className="next-gap">
        {odds
          ? settled === 0 && gap(odds[0], odds[1], [first.version, later.version])
          : pair.contests.some((c) => seen[c.record.id]?.failed)
            ? ""
            : "Reading the odds from the two markets…"}
      </p>
      {children({ visitors: fromVisitors(pair, seen), settled })}
      {visitor.account && <AccountNote part={part} account={visitor.account} href={ex.account} />}
    </>
  );
}
