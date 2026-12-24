import type { CSSProperties } from "react";
import court from "../../../../fixtures/cases/argentina-gdp-2013.json";
import evidence from "../../../../fixtures/markets/gdp-q3-2026.json";
import { FIXTURES, GDP, scaled } from "../data";
import { HEADLINE } from "../question";
import { Ext, Stamp, day } from "./ui";

const whole = (n: string) => Math.floor(Number(n)).toLocaleString("en-US");

/** One official figure, two readings of the contract: a bond case, with every figure linked to its paragraph in the judgment. */
function CourtCase() {
  const { growth, target_argentina, target_courts, payment } = court.figures;
  const courtName = (citation: string) => court.judgments.find((j) => j.citation === citation)?.court.split(",")[0];
  const readings = [
    { name: "The courts’ reading", target: target_courts, yes: true, owed: `About ${payment.value}, plus interest`, paras: `paras ${target_courts.paragraph}–${payment.paragraph}` },
    { name: "Argentina’s reading", target: target_argentina, yes: false, owed: "Nothing owed", paras: `para ${target_argentina.paragraph}` },
  ];
  const figures = [growth, ...readings.map((r) => r.target)].map((f) => parseFloat(f.value));
  const end = Math.ceil(Math.max(...figures));
  const at = (value: string) => `${((parseFloat(value) / end) * 100).toFixed(2)}%`;
  return (
    <article className="court" aria-label="Argentina’s GDP-linked bonds">
      <div className="court-say">
        <h3>Official growth for 2013 was {growth.value}. Did Argentina owe its bondholders?</h3>
        <p>
          The bonds paid for a year only if growth beat a target written in 1993 prices. In 2014 the statistics agency moved to
          2004 prices, and it never published full-year 2013 in the old ones. One clause said how to adjust the target, and the
          two sides read it differently.
        </p>
        <p className="quiet">
          Palladian Partners v Argentina:{" "}
          {court.judgments.map((j, i) => (
            <span key={j.citation}>
              {i > 0 && ", upheld in "}
              <Ext href={j.url}>{j.citation}</Ext>
            </span>
          ))}
        </p>
      </div>
      <div>
        <div className="line-chart" aria-hidden="true" style={{ "--growth": at(growth.value) } as CSSProperties}>
          <span className="line-bar">
            <span>{growth.value} growth</span>
          </span>
          {readings.map((r) => (
            <span key={r.name} className={`line-target ${r.yes ? "is-yes" : "is-no"}`} style={{ left: at(r.target.value) }}>
              <span>{r.target.value}</span>
            </span>
          ))}
          <span className="line-zero">0%</span>
          <span className="line-end">{end}%</span>
        </div>
        <div className="readings">
          {readings.map((r) => (
            <div key={r.name} className="side">
              <span className="side-name">{r.name} of the target</span>
              <span className="side-value">{r.target.value}</span>
              <Stamp is={r.yes ? "yes" : "no"}>{r.yes ? "YES" : "NO"}</Stamp>
              <span className="side-owed">{r.owed}</span>
              <span className="quiet">
                {courtName(r.target.citation)}, <Ext href={r.target.url}>{r.paras}</Ext>
              </span>
            </div>
          ))}
        </div>
      </div>
    </article>
  );
}

/** Two public markets on the page's own example, quoted from their APIs (fixtures/markets/, `pnpm fetch:evidence`), and a court case. */
export function Evidence() {
  const { kalshi, polymarket } = evidence;
  const second = FIXTURES.find((f) => f.extraction.ok && f.extraction.period === HEADLINE.period && f.extraction.label === "SECOND");
  return (
    <section id="evidence" className="band" aria-labelledby="evidence-h">
      <div className="wrap">
        <div className="say">
          <h2 id="evidence-h">This question already settles real money</h2>
          <p>
            Two prediction markets on this quarter had to say which estimate counts. Both wrote the first one into their rules.
          </p>
        </div>
        <div className="venues">
          <article aria-label="Kalshi">
            <p className="venue-figure">{whole(kalshi.volume_contracts)}</p>
            <p className="venue-unit">contracts traded on Kalshi</p>
            <h3>{kalshi.question}</h3>
            <p className="venue-end">
              <Stamp is={kalshi.result === "yes" ? "yes" : "no"}>Settled {kalshi.result.toUpperCase()}</Stamp>
              <span>
                at {kalshi.expiration_value} on {day(kalshi.settled_at)}.{" "}
                {second?.extraction.value && second.extraction.released_at && (
                  <>
                    BEA revised the figure to {scaled(second.extraction.value, GDP.scale)}% on {day(second.extraction.released_at)}.
                  </>
                )}
              </span>
            </p>
            <blockquote>“{kalshi.rule}”</blockquote>
            <p className="quiet">
              <Ext href={kalshi.source_url}>Kalshi API record</Ext>, {kalshi.ticker}
            </p>
          </article>
          <article aria-label="Polymarket">
            <p className="venue-figure">${whole(polymarket.volume_usd)}</p>
            <p className="venue-unit">traded on Polymarket</p>
            <h3>{polymarket.question}</h3>
            <p className="venue-end">
              <span>Settled on the advance estimate. If there had been none, its fallback was the next one out:</span>
            </p>
            <blockquote>“{polymarket.fallback_rule}”</blockquote>
            <p className="quiet">
              <Ext href={polymarket.page_url}>Market page</Ext>
            </p>
          </article>
        </div>
        <CourtCase />
        <p className="takeaway">
          On First Print the choice is a contract parameter, <code>FirstPrint</code> or <code>Label(SECOND)</code>, fixed before
          any money moves. Later figures can’t replace it. If the figure never comes out, the market refunds everyone after its
          deadline. <span className="quiet">None of these contracts use First Print.</span>
        </p>
      </div>
    </section>
  );
}
