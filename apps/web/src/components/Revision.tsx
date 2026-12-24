import type { CSSProperties } from "react";
import found from "../../../../fixtures/feeds/ampleforth-bea-revision.json";
import { Ext, day } from "./ui";

const { base, bea, needless, proposal, runs, wrong } = found;
const etherscan = (hash: string) => `https://etherscan.io/tx/${hash}`;
const target = (figure: string) => `$${Number(figure).toFixed(3)}`;
const first = runs.find((r) => r.at === wrong.from)!;
const before = runs[runs.indexOf(first) - 1]!;
const after = runs.find((r) => !r.index)!;
/** What all tokens were worth at the contract's own price on the first wrong day. */
const worth = `$${Math.round((Number(first.price) * Number(first.supply)) / 1e6)} million`;

/** Daily runs of a live contract, drawn to scale: a column per pair of figures it divided, as wide as the days it did so. */
function Targets() {
  const counts = [runs.indexOf(first), wrong.runs, runs.length - runs.indexOf(after)];
  return (
    <ol className="gap-line targets" style={{ "--columns": counts.map((n) => `minmax(0, ${n}fr)`).join(" ") } as CSSProperties}>
      <li>
        <span className="gap-bar">Old index, old base</span>
        <p className="gap-day">Until {day(before.at)}</p>
        <p className="gap-figure">{target(before.target)}</p>
        <p className="gap-sum">
          {wrong.index_before} ÷ {base.before}
        </p>
        <p>Both on BEA’s 2012 scale.</p>
        <p className="quiet">
          <Ext href={etherscan(before.tx)}>That day’s run</Ext>
        </p>
      </li>
      <li className="gap-wrong">
        <span className="gap-bar">New index, old base</span>
        <p className="gap-day">From {day(wrong.from)}</p>
        <p className="gap-figure">
          {target(wrong.target)} <span>instead of {target(wrong.corrected)}</span>
        </p>
        <p className="gap-sum">
          {wrong.index} ÷ {base.before}
        </p>
        <p>
          The index had moved to BEA’s 2017 scale. The constant hadn’t. The target was wrong for {wrong.runs} daily runs. In{" "}
          {needless.runs} of them the contract added {Number(needless.ampl).toLocaleString("en-US")} tokens to holders’ balances, although
          the price was already within {needless.percent}% of the right target.
        </p>
        <p className="quiet">
          <Ext href={etherscan(first.tx)}>The first wrong run</Ext>
        </p>
      </li>
      <li>
        <span className="gap-bar">New index, new base</span>
        <p className="gap-day">From {day(after.at)}</p>
        <p className="gap-figure">{target(after.target)}</p>
        <p className="gap-sum">
          {wrong.index} ÷ {base.after}
        </p>
        <p>It took a vote and a new version of the contract.</p>
        <p className="quiet links">
          <Ext href={etherscan(proposal.created_tx)}>Proposal {proposal.id}</Ext>
          <Ext href={etherscan(proposal.executed_tx)}>The upgrade</Ext>
        </p>
      </li>
    </ol>
  );
}

/** What a revision does to a contract that keeps one official figure as a constant, from fixtures/feeds/ (`pnpm fetch:evidence`). */
export function Revision() {
  return (
    <section id="revision" className="band" aria-labelledby="revision-h">
      <div className="wrap">
        <div className="say">
          <h2 id="revision-h">In 2023 a revision threw off a live contract</h2>
          <p>
            Ampleforth’s token on Ethereum, then worth about {worth}, follows a dollar target. Once a day its contract divided BEA’s
            price index by the index of July 2019, a constant in the contract. Then BEA revised the index and{" "}
            <Ext href={bea.url}>moved its base year</Ext> from 2012 to 2017.
          </p>
        </div>
        <Targets />
        <p className="takeaway">
          The proposal’s last point was to look for “alternative data sources which do not revise past data”. First Print keeps every
          version instead. A contract asks for both months <code>AsOf</code> the same day and gets two figures on one scale.{" "}
          <span className="quiet">Ampleforth doesn’t use First Print, and the live oracle carries this index’s quarterly change, not its level.</span>
        </p>
      </div>
    </section>
  );
}
