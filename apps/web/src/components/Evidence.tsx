import evidence from "../../../../fixtures/markets/gdp-q3-2026.json";
import { FIXTURES, GDP, scaled } from "../data";
import { HEADLINE } from "../question";
import { Badge, Ext, utc } from "./ui";

const whole = (n: string) => Math.floor(Number(n)).toLocaleString("en-US");

/** Two public markets on the page's own example, quoted from their APIs (fixtures/markets/, `pnpm fetch:markets`). */
export function Evidence() {
  const { kalshi, polymarket } = evidence;
  const second = FIXTURES.find((f) => f.extraction.ok && f.extraction.period === HEADLINE.period && f.extraction.label === "SECOND");
  return (
    <section id="evidence" aria-labelledby="evidence-h">
      <h2 id="evidence-h">This question already settles real money</h2>
      <p className="lede">
        Prediction markets on this quarter had to name an estimate too. Both picked the first print, and both did it in the
        text of their rules.
      </p>
      <div className="grid evidence">
        <article className="card" aria-label="Kalshi">
          <header>
            <span className="muted small">Kalshi {kalshi.ticker}</span>
            <Badge tone={kalshi.result === "yes" ? "good" : "bad"}>Settled {kalshi.result.toUpperCase()}</Badge>
          </header>
          <h3>{kalshi.question}</h3>
          <blockquote>“{kalshi.rule}”</blockquote>
          <p className="facts muted small">
            Settled at {kalshi.expiration_value} on {utc(kalshi.settled_at)}, {whole(kalshi.volume_contracts)} contracts traded.{" "}
            <Ext href={kalshi.source_url}>Kalshi API record</Ext>
          </p>
        </article>
        <article className="card" aria-label="Polymarket">
          <header>
            <span className="muted small">Polymarket</span>
            <Badge tone="neutral">Settled</Badge>
          </header>
          <h3>{polymarket.question}</h3>
          <blockquote>“{polymarket.fallback_rule}”</blockquote>
          <p className="facts muted small">
            Settled on the advance estimate, ${whole(polymarket.volume_usd)} traded. <Ext href={polymarket.page_url}>Market page</Ext>
          </p>
        </article>
      </div>
      {second?.extraction.value && (
        <p className="takeaway">
          {second.extraction.released_at && <>On {utc(second.extraction.released_at).slice(0, 10)}, </>}BEA revised the figure
          to {scaled(second.extraction.value, GDP.scale)}%. On First Print the same choice is a contract parameter,{" "}
          <code>FirstPrint</code> or <code>Label(SECOND)</code>, and the contract enforces it. These venues don't use First
          Print.
        </p>
      )}
    </section>
  );
}
