import { PAYEMS } from "../data";
import { span, utc, xlm } from "../format";
import type { Pair } from "../next";
import type { Standing } from "./Board";
import { Ext } from "./ui";

/** What to know before betting on one of the next US figures. */
export function NextFacts({
  pair,
  visitors,
  settled,
  now,
}: Standing & {
  pair: Pair;
  /** Unix seconds. */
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
        {pair.kalshi && (
          <>
            {" "}
            <Ext href={pair.kalshi}>Kalshi’s market</Ext> on this question pays on the first
            version.
          </>
        )}
      </li>
      <li>
        <strong>Winners share the pool</strong> Every later bet changes what yours pays. Each market
        settles on its own version, and anyone can settle it. If that version never reaches the
        oracle, it refunds everyone a week after the release.
      </li>
      <li>
        <strong>The odds started even</strong> The first {start ? xlm(start.amount) : "0"} XLM on
        each side is ours.{" "}
        {visitors > 0n
          ? `Later bets have added ${xlm(visitors)} XLM, our own tests included.`
          : "It is all test money."}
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
