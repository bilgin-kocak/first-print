import { isVersion } from "@first-print/chain/records";
import type { Deployment } from "../data";
import { HEAT } from "../figures";
import { labelName, monthDay } from "../format";
import { HOUSTON_DAY, HOUSTON_RUN, KALSHI_WEATHER, POLYMARKET_WEATHER, US_HIGHS } from "../heat";
import { askLink } from "../links";
import { Prints } from "./Prints";
import { Ext, Stamp } from "./ui";
import { Watch } from "./Watch";

/** The day the page opens with: what Kalshi paid on, and what the same high is on record as now. */
function Example({ deployment }: { deployment?: Deployment }) {
  const { period, morning, record, kalshi } = HOUSTON_DAY;
  const stored = (label: string) =>
    deployment?.vintages.find(isVersion({ series: HEAT.series.id, period, label }));
  const first = stored("MORNING");
  const corrected = stored("CORRECTED");
  return (
    <Prints
      question={`How hot was it in Houston on ${HEAT.period(period)}?`}
      why={
        <>
          The US weather service published both figures. It happened on {HOUSTON_RUN.days} days in a
          row: every high from {HOUSTON_RUN.from} to {HOUSTON_RUN.to} was{" "}
          <a href="#heat">corrected after the bets had been paid</a>.
        </>
      }
      line={HEAT.value(record - morning).replace("F", "")}
      sides={[
        {
          name: labelName("MORNING"),
          on: first && monthDay(first.released_at),
          value: HEAT.value(morning),
          stamp: <Stamp is="NO">Kalshi paid {kalshi.paid}</Stamp>,
          links: (
            <>
              <Ext href={first?.source_url}>The report</Ext>
              <Ext href={kalshi.source_url}>Kalshi’s record</Ext>
            </>
          ),
        },
        {
          name: "On record today",
          on: corrected && `since ${monthDay(corrected.released_at)}`,
          value: HEAT.value(record),
          stamp: <Stamp is="YES">Would pay {kalshi.record_is_in}</Stamp>,
          links: (
            <>
              <Ext href={corrected?.source_url}>The corrected table</Ext>
              {corrected && <a href={askLink(HEAT, period)}>Ask the oracle</a>}
            </>
          ),
        },
      ]}
    />
  );
}

/** The opening: what the page is for, one day that shows it, and how often it matters. */
export function Hero({
  deployment,
  betting,
}: {
  deployment?: Deployment;
  /** Whether a market on one of New York's next days takes bets. */
  betting?: boolean;
}) {
  return (
    <section className="hero wrap" aria-labelledby="hero-h">
      <h1 id="hero-h">
        Official numbers get corrected. Which one should your smart contract pay on?
      </h1>
      <div className="hero-say">
        <p>
          Every day, millions of dollars are bet on numbers that change after they are published: a
          city’s high temperature, the jobs report, GDP. First Print keeps every official version on
          Stellar, so a market or an insurance policy names the one it pays on before any money
          moves.
        </p>
        <p className="actions">
          <span className="actions-main">
            <a className="button" href={betting ? "#weather" : "#try"}>
              {betting ? "Bet on tomorrow’s high in New York" : "Try it live"}
            </a>
            <Watch />
          </span>
          <a href="#attack">Try to cheat it</a>
          <span className="actions-note">Runs on Stellar testnet. You don’t need a wallet.</span>
        </p>
      </div>

      <Example deployment={deployment} />
      <ul className="stakes">
        <li>
          <strong>{POLYMARKET_WEATHER.volume}</strong> was bet on daily temperatures on Polymarket
          from {POLYMARKET_WEATHER.from} to {POLYMARKET_WEATHER.to}, in about{" "}
          {POLYMARKET_WEATHER.perDay} new markets a day. They pay out on chain, and{" "}
          <a href="#heat">
            {POLYMARKET_WEATHER.allSay ? "the rules of each one say" : "their rules say"} which
            corrections still count
          </a>
          .
        </li>
        <li>
          <strong>{KALSHI_WEATHER}</strong> contracts have traded on Kalshi’s weather markets. Once
          one has paid, <a href="#heat">a later correction changes nothing</a>.
        </li>
        <li>
          <strong>
            {US_HIGHS.changed} of {US_HIGHS.days}
          </strong>{" "}
          highs in {US_HIGHS.cities} US cities since {US_HIGHS.since} were different in the next
          morning’s report than in the evening’s.
        </li>
      </ul>
    </section>
  );
}
