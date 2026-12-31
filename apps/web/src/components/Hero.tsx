import demand from "../../../../fixtures/markets/stellar-demand.json";
import weather from "../../../../fixtures/markets/weather.json";
import { REPO_URL } from "../config";
import type { Deployment } from "../data";
import { onMore } from "../links";
import { COMPLAINT, PAID_URL, RECORDED, REPORTED, celsius } from "../paris";
import { jobs } from "../revised-answers";
import { ParisBet } from "./ParisBet";
import { Ext } from "./ui";

const { polymarket } = weather;
const { changed, followed } = jobs;

/** The opening: one evening with two official numbers, what the project does, and who needs it. */
export function Hero({ deployment }: { deployment?: Deployment }) {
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
      <ParisBet deployment={deployment}>
        <p>
          On the evening of April 15, 2026, one report from a Paris airport jumped to 22 °C. Half an
          hour later it was back at 16. <Ext href={PAID_URL}>Polymarket paid on the jump</Ext>, and{" "}
          <Ext href={COMPLAINT.url}>a complaint went to the police</Ext>.
        </p>
        <p>
          First Print is an oracle on Stellar that keeps both numbers. A bet or an insurance
          contract names the one it pays on before any money moves.
        </p>
      </ParisBet>
      <ul className="stakes">
        <li>
          <strong>${(polymarket.volume_usd / 1e6).toFixed(1)} million</strong> was bet on daily
          temperatures on Polymarket from December 1 to 25, 2026.{" "}
          <Ext href={`${REPO_URL}/blob/main/docs/EVIDENCE.md#bets-on-the-weather`}>The count</Ext>
        </li>
        <li>
          <strong>
            {changed.reports} of {followed.reports}
          </strong>{" "}
          US jobs reports were corrected later in a way that changed an answer Kalshi had already
          paid. <a href={onMore("#often")}>See when</a>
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
