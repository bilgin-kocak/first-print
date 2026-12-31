import { postings } from "../../../../fixtures/commerce/postings.json";
import weather from "../../../../fixtures/markets/weather.json";
import { REPO_URL } from "../config";
import type { Deployment } from "../data";
import { onMore } from "../links";
import { COMPLAINT, PAID_URL, RECORDED, REPORTED, TRADER, celsius } from "../paris";
import { growth, jobs } from "../revised-answers";
import { ParisBet } from "./ParisBet";
import { Ext } from "./ui";

const { polymarket } = weather;
/** The answers on US jobs and growth that a later estimate followed, and those that it changed. */
const FOLLOWED = jobs.followed.questions + growth.followed.questions;
const CHANGED = jobs.changed.questions + growth.changed.questions;

/** The opening: one evening with two official numbers, what the project does, and three facts. */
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
          hour later it was back at 16. <Ext href={PAID_URL}>Polymarket paid on the jump</Ext>, as
          its rules say, and{" "}
          <Ext href={TRADER.url}>
            one trader made {TRADER.profit} with a {TRADER.stake} bet
          </Ext>
          . <Ext href={COMPLAINT.url}>A complaint about possible tampering</Ext> went to the police.
        </p>
        <p>
          First Print is an oracle for official numbers: temperatures, storms, jobs, growth. It
          keeps the first one, the “first print”, and later ones side by side. A bet, an insurance
          or an aid contract names the one it pays on before any money moves. It runs on Stellar,
          where the US government already posts hashes of its growth reports.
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
            {CHANGED} of {FOLLOWED}
          </strong>{" "}
          times, a later estimate of US jobs or growth gave another answer than the one Kalshi had
          paid by its rules. <a href={onMore("#often")}>See when</a>
        </li>
        <li>
          <strong>{postings.length} hashes</strong> of GDP reports are on Stellar mainnet, posted by
          the US Commerce Department. We sign a growth figure only if its report has one of them.{" "}
          <a href="#timeline">Check one</a>
        </li>
      </ul>
    </section>
  );
}
