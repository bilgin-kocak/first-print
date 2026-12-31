import type { Ref } from "react";
import demand from "../../../../fixtures/markets/stellar-demand.json";
import weather from "../../../../fixtures/markets/weather.json";
import { REPO_URL } from "../config";
import type { Deployment } from "../data";
import { onMore } from "../links";
import { COMPLAINT, PAID_URL, RECORDED, REPORTED, TRADER, celsius } from "../paris";
import { jobs } from "../revised-answers";
import { ParisBet } from "./ParisBet";
import { Ext } from "./ui";

const { polymarket } = weather;
const { changed, followed } = jobs;

/** The opening: one evening with two official numbers, what the project does, and who needs it. */
export function Hero({
  deployment,
  start,
}: {
  deployment?: Deployment;
  /** The demo's button, for the one in the header. */
  start?: Ref<HTMLButtonElement>;
}) {
  return (
    <section className="hero wrap" aria-labelledby="hero-h">
      <h1 id="hero-h">
        <span>
          The bet paid on <b className="is-first">{celsius(REPORTED.value)}</b>.
        </span>{" "}
        <span>
          The official record says <b className="is-later">{celsius(RECORDED.value)}</b>.
        </span>
      </h1>
      <ParisBet deployment={deployment} start={start}>
        <p>
          On the evening of April 15, 2026, one report from a Paris airport jumped to 22 °C. Half an
          hour later it was back at 16. <Ext href={PAID_URL}>Polymarket paid on the jump</Ext>, as
          its rules say, and{" "}
          <Ext href={TRADER.url}>
            one trader made {TRADER.profit} with a {TRADER.stake} bet
          </Ext>
          . <Ext href={COMPLAINT.url}>A complaint about possible tampering</Ext> went to the police.
        </p>
        <p>
          First Print is an oracle on Stellar that keeps both numbers. A bet or an insurance
          contract names the one it pays on before any money moves.
        </p>
      </ParisBet>
      <ul className="stakes">
        <li>
          <strong>${(polymarket.volume_usd / 1e6).toFixed(1)} million</strong> is the volume that
          Polymarket shows on cities’ daily highs and lows, December 1 to 25, 2026.{" "}
          <Ext href={`${REPO_URL}/blob/main/docs/EVIDENCE.md#bets-on-the-weather`}>The count</Ext>
        </li>
        <li>
          <strong>
            {changed.reports} of {followed.reports}
          </strong>{" "}
          US jobs reports were followed by an estimate that gives another answer than the one Kalshi
          had paid by its rules. <a href={onMore("#often")}>See when</a>
        </li>
        <li>
          <strong>{demand.builders.accounts} GitHub accounts</strong> have a repository for a
          prediction market on Stellar, and {demand.relief.accounts} for crop or weather insurance
          or for disaster aid. <a href="#cases">Who needs this</a>
        </li>
      </ul>
    </section>
  );
}
