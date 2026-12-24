import { useEffect, useMemo, useState } from "react";
import source from "../../../../fixtures/third-party/stellar-hedge/source.json";
import { readFeed } from "../chain";
import { REPO_URL, explorer } from "../config";
import { LABEL_NAMES, periodName, scaled, xlm, type Deployment, type HedgeRecord } from "../data";
import { feedCommand } from "../snippets";
import { MarketSide } from "./Markets";
import { Copy, Ext, Stamp, type Answer } from "./ui";

type Settled = HedgeRecord["markets"][number] & { resolve: NonNullable<HedgeRecord["markets"][number]["resolve"]> };
type Reading = { state: "loading" } | { state: "ok"; price?: bigint } | { state: "error"; error: string };

const OUTCOMES: Record<string, { word: string; is?: Answer }> = {
  ResolvedYes: { word: "YES", is: "yes" },
  ResolvedNo: { word: "NO", is: "no" },
  Void: { word: "VOID", is: "void" },
};

/** The feed's 14 decimals, without the zeros an estimate never fills: "4.3". */
const figure = (price: string | bigint) => scaled(price, 14).replace(/(\.\d)0+$/, "$1");

/** `20263_FIRST_PRINT` → "Q3 2026", "first print". */
function inWords(asset: string): { period: string; version: string } {
  const [period, ...version] = asset.split("_");
  const label = version.join("_");
  return { period: periodName(Number(period)), version: label === "FIRST_PRINT" ? "first print" : (LABEL_NAMES[label] ?? label).toLowerCase() };
}

/** Asks the feed for each figure, as the market's price guard did when it settled. */
function usePrices(d: Deployment | undefined, markets: readonly Settled[]): Reading[] {
  const [readings, setReadings] = useState<Record<string, Reading>>({});
  useEffect(() => {
    if (!d) return;
    let live = true;
    const done = (asset: string, r: Reading) => live && setReadings((all) => ({ ...all, [asset]: r }));
    for (const { asset } of markets) {
      readFeed(d, asset).then(
        (price) => done(asset, { state: "ok", price }),
        (e: Error) => done(asset, { state: "error", error: e.message }),
      );
    }
    return () => {
      live = false;
    };
  }, [d, markets]);
  return markets.map((m) => readings[m.asset] ?? { state: "loading" });
}

/** A market that another author wrote for token prices, settled on two estimates through the SEP-40 feed. */
export function Outside({ deployments }: { deployments: readonly Deployment[] }) {
  const d = deployments.find((x) => x.hedge?.markets.some((m) => m.resolve));
  const markets = useMemo(() => (d?.hedge?.markets ?? []).flatMap((m) => (m.resolve ? [{ ...m, resolve: m.resolve }] : [])), [d]);
  const readings = usePrices(d, markets);
  if (!d?.hedge || markets.length === 0) return null;

  const ex = explorer(d);
  const above = figure(d.hedge.threshold);
  const failed = readings.find((r) => r.state === "error");
  const feed = deployments.find((x) => x.kind === "live" && x.contracts?.feed) ?? d;
  const command = feedCommand(feed);
  const staked = (m: Settled, side: "Yes" | "No") => m.stakes.filter((s) => s.side === side).reduce((t, s) => t + BigInt(s.amount), 0n);

  return (
    <section id="outside" className="band" aria-labelledby="outside-h">
      <div className="wrap">
        <div className="say">
          <h2 id="outside-h">A market built for token prices settles on it too</h2>
          <p>
            {source.project} is another author’s yes/no market, written to read price feeds like Reflector’s. We gave its published
            contracts our feed as their source and changed nothing in their code. The feed puts the estimate in the asset’s name.
          </p>
        </div>
        <div>
          {markets.map((m, i) => {
            const { period, version } = inWords(m.asset);
            const o = OUTCOMES[m.resolve.status] ?? { word: m.resolve.status };
            const r = readings[i]!;
            const price = r.state === "ok" && r.price !== undefined ? r.price : m.resolve.price;
            return (
              <article key={m.id} className="market" aria-label={`${source.project} market ${m.id}`}>
                <Stamp is={o.is}>{o.word}</Stamp>
                <div>
                  <h3>
                    Was {period} real GDP growth above {above}%? ({version})
                  </h3>
                  <p>
                    It asks for the price of <code>{m.asset}</code>.
                  </p>
                  <p>{o.is === "void" ? "The feed had no price in time, so everyone was refunded." : `The feed answers ${figure(price)}, so ${o.word} was paid.`}</p>
                </div>
                <MarketSide
                  yes={staked(m, "Yes")}
                  no={staked(m, "No")}
                  txs={[
                    { href: ex.tx(m.create_tx), text: "created" },
                    ...m.stakes.map((s) => ({ href: ex.tx(s.tx), text: `${s.role} staked ${xlm(s.amount)} XLM on ${s.side.toUpperCase()}` })),
                    { href: ex.tx(m.resolve.tx), text: "resolved" },
                    ...m.claims.map((c) => ({ href: ex.tx(c.tx), text: `${c.role} claimed ${xlm(c.amount)} XLM` })),
                  ]}
                />
              </article>
            );
          })}
        </div>
        <div className="outside-after">
          <div>
            <h3>Use it from any contract that reads prices</h3>
            <p>
              The feed answers SEP-40, the calls Reflector’s feeds answer, in the same 14 decimals. Point your contract at it and
              ask for an estimate by name.
            </p>
            <p>
              Until an estimate is final, and whenever it is disputed or cancelled, the feed has no price for it. The market
              above would then refund everyone.
            </p>
          </div>
          <div>
            {command && (
              <div className="terminal">
                <p>
                  <span>Ask the {feed.kind === "live" ? "live " : ""}feed from a terminal</span>
                  <Copy text={command} label="Copy command" />
                </p>
                <pre className="code" tabIndex={0} aria-label="Terminal command for the feed">
                  <code>{command}</code>
                </pre>
              </div>
            )}
            <p className="quiet">
              {failed?.state === "error" && `The feed couldn’t be read just now (${failed.error}); these are the answers the demo run recorded. `}
              {source.project}’s author isn’t involved in First Print. We ran our own copy of the code published on testnet.
            </p>
            <p className="quiet links">
              <Ext href={source.site}>{source.project}</Ext>
              <Ext href={ex.contract(d.hedge.market.id)}>Our copy of its market</Ext>
              <Ext href={explorer(feed).contract(feed.contracts!.feed!.id)}>Feed contract</Ext>
              <Ext href={`${REPO_URL}/blob/main/contracts/feed/src/lib.rs`}>Feed source</Ext>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
