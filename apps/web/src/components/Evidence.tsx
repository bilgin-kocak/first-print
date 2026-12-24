import court from "../../../../fixtures/cases/argentina-gdp-2013.json";
import evidence from "../../../../fixtures/markets/gdp-q3-2026.json";
import { FIXTURES, GDP, scaled } from "../data";
import { HEADLINE } from "../question";
import { Badge, Ext, utc } from "./ui";

const whole = (n: string) => Math.floor(Number(n)).toLocaleString("en-US");

/** One official figure, two readings of the contract: a bond case, with every figure linked to its paragraph in the judgment. */
function CourtCase() {
  const { growth, target_argentina, target_courts, payment } = court.figures;
  const courtName = (citation: string) => court.judgments.find((j) => j.citation === citation)?.court.split(",")[0];
  const sides = [
    { name: "Argentina's reading", target: target_argentina, yes: false, owed: "Nothing owed", paras: `para ${target_argentina.paragraph}` },
    {
      name: "The courts' reading",
      target: target_courts,
      yes: true,
      owed: `About ${payment.value}, plus interest`,
      paras: `paras ${target_courts.paragraph}–${payment.paragraph}`,
    },
  ];
  return (
    <article className="card court" aria-label="Argentina's GDP-linked bonds">
      <div>
        <header>
          <span className="muted small">Argentina's GDP-linked bonds</span>
          <Badge>Decided in court</Badge>
        </header>
        <h3>Official growth for 2013 was {growth.value}. Was a payment due?</h3>
        <p>
          The bonds paid for a year only if growth beat a target written in 1993 prices. In 2014 the statistics agency moved to
          2004 prices, and it never published full-year 2013 in the old ones. One clause said how to adjust the target, and the
          two sides read it differently.
        </p>
        <p className="facts muted small">
          Palladian Partners v Argentina:{" "}
          {court.judgments.map((j, i) => (
            <span key={j.citation}>
              {i > 0 && ", upheld in "}
              <Ext href={j.url}>{j.citation}</Ext>
            </span>
          ))}
        </p>
      </div>
      <div className="fork-sides">
        {sides.map((s) => (
          <div key={s.name} className={`side ${s.yes ? "side-yes" : "side-no"}`}>
            <span className="side-name">{s.name}: growth had to beat</span>
            <span className="side-value">{s.target.value}</span>
            <span className="side-verdict">{s.yes ? "YES" : "NO"}</span>
            <span className="small">{s.owed}</span>
            <span className="small">
              Source:{" "}
              <Ext href={s.target.url}>
                {courtName(s.target.citation)}, <span className="nowrap">{s.paras}</span>
              </Ext>
            </span>
          </div>
        ))}
      </div>
    </article>
  );
}

/** Two public markets on the page's own example, quoted from their APIs (fixtures/markets/, `pnpm fetch:markets`), and a court case. */
export function Evidence() {
  const { kalshi, polymarket } = evidence;
  const second = FIXTURES.find((f) => f.extraction.ok && f.extraction.period === HEADLINE.period && f.extraction.label === "SECOND");
  return (
    <section id="evidence" aria-labelledby="evidence-h">
      <h2 id="evidence-h">This question already settles real money</h2>
      <p className="lede">
        Two prediction markets on this quarter had to name an estimate, and both wrote the first print into their rules. When
        the official figures changed under Argentina's GDP-linked bonds, a court had to decide what was owed.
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
            {second?.extraction.value && second.extraction.released_at && (
              <>
                BEA revised the figure to {scaled(second.extraction.value, GDP.scale)}% on{" "}
                {utc(second.extraction.released_at).slice(0, 10)}.{" "}
              </>
            )}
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
        <CourtCase />
      </div>
      <p className="takeaway">
        On First Print, which figure counts is a contract parameter, <code>FirstPrint</code> or <code>Label(SECOND)</code>,
        fixed before any money moves. Later figures can't replace it, and if it never comes out, the market refunds everyone
        after its deadline. None of these contracts use First Print.
      </p>
    </section>
  );
}
