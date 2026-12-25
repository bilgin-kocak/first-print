import type { CSSProperties } from "react";
import { settledOutcome } from "@first-print/chain/records";
import cancelled from "../../../../fixtures/markets/gdp-q3-2025.json";
import { commerceTx, explorer } from "../config";
import {
  GDP,
  GDP_2025Q3,
  release,
  type Deployment,
  type FixtureDoc,
  type MarketRecord,
} from "../data";
import { day, scaled } from "../format";
import { yesNo } from "../question";
import { Ext, Fold, Stamp } from "./ui";

const BEA_NOTICE = "https://www.bea.gov/news/blog/2025-12-10/economic-release-schedule-updates";

const percent = (doc: FixtureDoc) => `${scaled(doc.extraction.value ?? "0", GDP.scale)}%`;

function GovernmentHash({ doc }: { doc: FixtureDoc }) {
  return doc.posting ? <Ext href={commerceTx(doc.posting.tx_hash)}>Government hash</Ext> : null;
}

/**
 * Q3 2025, drawn to scale: a column per event, as wide as the days until the next. The bar is
 * yellow while the quarter had no figure.
 */
function MissingEstimate() {
  const { kalshi, polymarket } = cancelled;
  const before = release(20252, "THIRD");
  const first = release(20253, "INITIAL");
  if (!before?.extraction.released_at || !first?.extraction.released_at) return null;

  const paid = yesNo(kalshi.flipped.result === "yes");
  const dates = [
    before.extraction.released_at,
    kalshi.closed_at,
    kalshi.settled_at,
    first.extraction.released_at,
  ] as const;
  const days = dates
    .slice(1)
    .map((d, i) => Math.round((Date.parse(d) - Date.parse(dates[i]!)) / 86_400_000));
  const columns = [...days, 30].map((n) => `minmax(0, ${n}fr)`).join(" ");
  return (
    <ol className="gap-line" style={{ "--columns": columns } as CSSProperties}>
      <li>
        <span className="gap-bar">Latest figure: Q2</span>
        <p className="gap-day">{day(dates[0])}</p>
        <p className="gap-figure">{percent(before)}</p>
        <p>BEA’s third estimate for the second quarter.</p>
        <p className="quiet">
          <GovernmentHash doc={before} />
        </p>
      </li>
      <li className="gap-empty">
        <span className="gap-bar">No figure for Q3</span>
        <p className="gap-day">{day(dates[1])}</p>
        <p className="gap-figure">None</p>
        <p>The advance estimate for Q3 was due. BEA cancelled it after the shutdown.</p>
        <p className="quiet">
          <Ext href={BEA_NOTICE}>BEA’s notice</Ext>
        </p>
      </li>
      <li className="gap-empty gap-settled">
        <span className="gap-bar" />
        <p className="gap-day">{day(dates[2])}</p>
        <p className="gap-figure">{kalshi.settled_on}%</p>
        <Stamp is={paid}>Settled {paid}</Stamp>
        <p>
          Kalshi settled all {kalshi.markets} of its Q3 markets on this figure,{" "}
          {Math.floor(Number(kalshi.volume_contracts)).toLocaleString("en-US")} contracts.
        </p>
        <p className="quiet">
          <Ext href={kalshi.flipped.source_url}>Kalshi API record</Ext>
        </p>
      </li>
      <li className="gap-known">
        <span className="gap-bar">First figure for Q3</span>
        <p className="gap-day">{day(dates[3])}</p>
        <p className="gap-figure">{percent(first)}</p>
        <Stamp is="YES">Would be YES</Stamp>
        <p>
          BEA’s first estimate for Q3. Polymarket had named the same cancelled one. It waited, and
          settled after this.
        </p>
        <p className="quiet links">
          <GovernmentHash doc={first} />
          <Ext href={polymarket.page_url}>Polymarket’s market</Ext>
        </p>
      </li>
    </ol>
  );
}

/**
 * The demo run's two markets on that quarter: one on the cancelled estimate, one on the first that
 * came out.
 */
function Replay({ deployments }: { deployments: readonly Deployment[] }) {
  const replayed = (m: MarketRecord) => m.series === GDP_2025Q3.id && m.settle?.tx !== undefined;
  const d = deployments.find((x) => x.markets.some(replayed));
  const market = (policy: string) => d?.markets.find((m) => replayed(m) && m.policy === policy);
  const named = market("Label(ADV)");
  const first = market("FirstPrint");
  const doc = release(20253, "INITIAL");
  if (!d || !named || !first || !doc) return null;

  const rows = [
    {
      m: named,
      code: "Label(ADV)",
      name: "the advance estimate, as in Kalshi’s rule",
      text: "The estimate was cancelled, so every stake went back.",
    },
    {
      m: first,
      code: "FirstPrint",
      name: "the first figure BEA publishes",
      text: `That was ${percent(doc)}, so ${settledOutcome(first)} was paid.`,
    },
  ];
  return (
    <div className="replay" role="group" aria-label="The same question on First Print">
      <div>
        <h3>The same question on First Print</h3>
        <p>
          We replayed it on testnet on {day(d.created_at)}, with BEA’s document and the hash the
          government posted. The outcome depends on the rule each market named, and neither one
          could settle on another quarter’s figure.
        </p>
      </div>
      <ul>
        {rows.map(({ m, code, name, text }) => (
          <li key={code}>
            <Stamp is={settledOutcome(m)} />
            <div>
              <p>
                <code>{code}</code> <span>{name}</span>
              </p>
              <p>
                {text} {m.settle?.tx && <Ext href={explorer(d).tx(m.settle.tx)}>See it settle</Ext>}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The case that shows why a contract should name its version in code, quoted from fixtures/markets/
 * (`pnpm fetch:evidence`).
 */
export function Evidence({ deployments }: { deployments: readonly Deployment[] }) {
  return (
    <Fold
      id="evidence"
      title="In 2025 a market settled before its number existed"
      say="Day by day, and replayed on First Print"
    >
      <p className="fold-say">
        Kalshi asked: “{cancelled.kalshi.flipped.question}” Its rule named BEA’s advance estimate.
        That estimate was cancelled, and the market settled anyway, on the same figure BEA had last
        published for the quarter before.
      </p>
      <MissingEstimate />
      <Replay deployments={deployments} />
    </Fold>
  );
}
