import { useState, type CSSProperties } from "react";
import cancelled from "../../../../fixtures/markets/gdp-q3-2025.json";
import { FEED, feedQuarters, type FeedRound } from "../feed";
import { LABEL_NAMES, day, periodName, utc } from "../format";
import { Ext, Fold } from "./ui";

const QUARTERS = feedQuarters(FEED.rounds);
const ANSWERS = QUARTERS.flatMap((q) => q.answers.map((a) => ({ ...a, period: q.period })));
const CHANGES = {
  quarters: ANSWERS.filter((a) => a.change === "new quarter").length,
  revisions: ANSWERS.filter((a) => a.change === "revision").length,
};
const VALUES = ANSWERS.map((a) => Number(a.answer));
const LOW = Math.min(0, ...VALUES);
const RANGE = Math.max(0, ...VALUES) - LOW;
const share = (n: number) => `${((n / RANGE) * 100).toFixed(2)}%`;

/** The round's quarter and estimate in words, from BEA's documents. */
function source(r: FeedRound): string {
  if (!r.period) return "";
  return r.label
    ? `${periodName(r.period)}, ${(LABEL_NAMES[r.label] ?? r.label).toLowerCase()}`
    : periodName(r.period);
}

/**
 * A bar per answer. The pointer picks one directly, and `said` puts the picked one in words for the
 * slider. The chart is the slider's label, so after a click the arrow keys go on from there.
 */
function Bars({
  chosen,
  choose,
  said,
}: {
  chosen: number;
  choose: (i: number) => void;
  said: string;
}) {
  return (
    <label className="feed-chart" style={{ "--zero": share(-LOW) } as CSSProperties}>
      {QUARTERS.map((q) => (
        <span
          key={q.answers[0]!.round}
          className="feed-quarter"
          style={{ flexGrow: q.answers.length }}
          aria-hidden="true"
        >
          <span className="feed-bars">
            {q.answers.map((a) => {
              const i = ANSWERS.findIndex((x) => x.round === a.round);
              const value = Number(a.answer);
              return (
                <span
                  key={a.round}
                  className={`feed-bar ${a.change === "revision" ? "is-revision" : a.change ? "is-new" : ""} ${i === chosen ? "is-chosen" : ""}`}
                  onPointerEnter={() => choose(i)}
                  onClick={() => choose(i)}
                  style={
                    {
                      "--from": share(Math.min(0, value) - LOW),
                      "--size": share(Math.abs(value)),
                    } as CSSProperties
                  }
                >
                  <span>{a.answer}</span>
                </span>
              );
            })}
          </span>
          <span className="feed-period">{q.period ? periodName(q.period) : ""}</span>
        </span>
      ))}
      <input
        className="over-chart"
        type="range"
        min={0}
        max={ANSWERS.length - 1}
        value={chosen}
        onChange={(e) => choose(Number(e.target.value))}
        aria-label="The feed’s answers in order, in percent. The table below lists them all."
        aria-valuetext={said}
      />
    </label>
  );
}

/** Why the latest value of a feed can't settle a question about one estimate. */
export function Feed() {
  const [chosen, setChosen] = useState(ANSWERS.length - 1);
  const now = ANSWERS[chosen]!;
  const before = ANSWERS[chosen - 1];
  const why =
    now.change === "revision" && before
      ? `BEA had revised the ${before.answer} the feed gave before.`
      : now.change
        ? "BEA had published a new quarter."
        : "This was the feed’s first answer.";
  // The first round after the hour the cancelled estimate was due.
  const stale = FEED.rounds.find(
    (r) => Date.parse(r.updated_at) > Date.parse(cancelled.kalshi.closed_at),
  );
  return (
    <Fold
      id="feed"
      title="A feed gives the latest number, not the estimate"
      say="Every answer of Chainlink’s US GDP feed"
    >
      <p className="fold-say">
        Chainlink’s US GDP feed on Ethereum has changed its answer{" "}
        {CHANGES.quarters + CHANGES.revisions} times since {day(FEED.rounds[0]!.updated_at)}. BEA
        had published a new quarter {CHANGES.quarters} times. The other {CHANGES.revisions} times it
        had revised one the feed had already answered.
      </p>
      <p className="feed-key">
        <span className="is-new">{CHANGES.quarters} new quarters</span>
        <span className="is-revision">{CHANGES.revisions} revisions</span>
        <span>the feed’s first answer</span>
      </p>
      <Bars
        chosen={chosen}
        choose={setChosen}
        said={`The feed says ${now.answer}, updated ${utc(now.updated_at)}. It doesn’t say ${source(now)}. ${why}`}
      />
      <div className="feed-read">
        <div>
          <h3>The feed says</h3>
          <p>
            <strong>{now.answer}</strong> updated {utc(now.updated_at)}
          </p>
        </div>
        <div className="feed-missing">
          <h3>It doesn’t say</h3>
          <p>
            <strong>{source(now)}</strong> {why}
          </p>
        </div>
      </div>
      {stale && (
        <p className="feed-stale">
          The update time doesn’t help. Round {stale.round} came on {utc(stale.updated_at)}, minutes
          after the estimate that BEA cancelled was due, and sent the quarter before’s{" "}
          {stale.answer} again. A contract that takes the first update after a release would have
          settled on it. An answer from First Print names the estimate and its release time.
        </p>
      )}
      <details>
        <summary>All {FEED.rounds.length} rounds</summary>
        <div
          className="table-scroll"
          tabIndex={0}
          role="region"
          aria-label="Every round of the feed"
        >
          <table>
            <thead>
              <tr>
                <th>Round</th>
                <th>Answer</th>
                <th>Updated</th>
                <th>What it was, from BEA’s documents</th>
              </tr>
            </thead>
            <tbody>
              {FEED.rounds.map((r, i) => (
                <tr key={r.round}>
                  <td>{r.round}</td>
                  <td>{r.answer}</td>
                  <td>{utc(r.updated_at)}</td>
                  <td>
                    {r.change
                      ? `${source(r)} (${r.change})`
                      : i
                        ? "The same answer again"
                        : "The first answer"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <p className="quiet">
        Read from <Ext href={`https://etherscan.io/address/${FEED.proxy}`}>the feed’s contract</Ext>{" "}
        at Ethereum block {FEED.read_at_block.toLocaleString("en-US")}.
      </p>
    </Fold>
  );
}
