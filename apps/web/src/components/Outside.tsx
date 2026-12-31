import { useMemo } from "react";
import type { Outcome } from "@first-print/chain/records";
import source from "../../../../fixtures/third-party/stellar-hedge/source.json";
import { idOf, readFeed } from "../chain";
import { REPO_URL, explorer } from "../config";
import type { Deployment, HedgeRecord } from "../data";
import { labelName, periodName, scaled, xlm } from "../format";
import { onMain } from "../links";
import { useReadings, type Reading } from "../readings";
import { MarketSide } from "./Markets";
import { Ext, Fold, Stamp } from "./ui";

type Settled = HedgeRecord["markets"][number] & {
  resolve: NonNullable<HedgeRecord["markets"][number]["resolve"]>;
};

/** Their contract's word for each outcome. */
const OUTCOMES: Record<string, Outcome> = { ResolvedYes: "YES", ResolvedNo: "NO", Void: "VOID" };

/** The feed's 14 decimals, without the zeros an estimate never fills: "4.3". */
const figure = (price: string | bigint) => scaled(price, 14).replace(/(\.\d)0+$/, "$1");

/** What the feed's asset names: `20263_FIRST_PRINT` → "Q3 2026", "first print". */
function named(asset: string): { period: string; version: string } {
  const [period, ...version] = asset.split("_");
  const label = version.join("_");
  return {
    period: periodName(Number(period)),
    version: label === "FIRST_PRINT" ? "first print" : labelName(label).toLowerCase(),
  };
}

/** What the feed told the market when it settled, and what it says now. */
function prices({ resolve }: Settled, won: string, now: Reading<bigint | undefined>): string {
  const then = `The feed answered ${figure(resolve.price)}, so ${won} won.`;
  if (now.state === "loading") return then;
  if (now.state === "failed") return `${then} It couldn’t be asked again just now: ${now.why}.`;
  if (now.value === undefined) return `${then} Asked again just now, it has no price.`;
  return `${then} Asked again just now, it says ${now.value === BigInt(resolve.price) ? "the same" : figure(now.value)}.`;
}

/**
 * A market that another author wrote for token prices, settled on two estimates through the SEP-40
 * feed.
 */
export function Outside({ deployments }: { deployments: readonly Deployment[] }) {
  const d = deployments.find((x) => x.hedge?.markets.some((m) => m.resolve));
  const markets = useMemo(
    () =>
      (d?.hedge?.markets ?? []).flatMap((m) => (m.resolve ? [{ ...m, resolve: m.resolve }] : [])),
    [d],
  );
  // The call that the market's price guard made when it settled.
  const read = useReadings(
    useMemo(
      () => d && Object.fromEntries(markets.map((m) => [m.asset, () => readFeed(d, m.asset)])),
      [d, markets],
    ),
  );
  if (!d?.hedge || markets.length === 0) return null;

  const ex = explorer(d);
  const above = figure(d.hedge.threshold);
  const feed = deployments.find((x) => x.kind === "live" && x.contracts.feed) ?? d;
  const staked = (m: Settled, side: "Yes" | "No") =>
    m.stakes.filter((s) => s.side === side).reduce((t, s) => t + BigInt(s.amount), 0n);

  return (
    <Fold
      id="outside"
      title="A market built for token prices settles on it too"
      say={`${source.project}, another author’s contracts, unchanged`}
    >
      <p className="fold-say">
        {source.project} is another author’s yes/no market, written to read price feeds like
        Reflector’s. We gave its published contracts our feed as their source and changed nothing in
        their code. The feed puts the estimate in the asset’s name.
      </p>
      <div>
        {markets.map((m) => {
          const { period, version } = named(m.asset);
          const outcome = OUTCOMES[m.resolve.status];
          const word = outcome ?? m.resolve.status;
          return (
            <article key={m.id} className="market" aria-label={`${source.project} market ${m.id}`}>
              <Stamp is={outcome}>{word}</Stamp>
              <div>
                <h3>
                  Was {period} real GDP growth above {above}%? ({version})
                </h3>
                <p>
                  It asks for the price of <code>{m.asset}</code>.
                </p>
                <p>
                  {outcome === "VOID"
                    ? "The feed had no price in time, so everyone gets their stake back."
                    : prices(m, word, read(m.asset))}
                </p>
              </div>
              <MarketSide
                yes={staked(m, "Yes")}
                no={staked(m, "No")}
                txs={[
                  { href: ex.tx(m.create_tx), text: "created" },
                  ...m.stakes.map((s) => ({
                    href: ex.tx(s.tx),
                    text: `${s.role} staked ${xlm(s.amount)} XLM on ${s.side.toUpperCase()}`,
                  })),
                  { href: ex.tx(m.resolve.tx), text: "resolved" },
                  ...m.claims.map((c) => ({
                    href: ex.tx(c.tx),
                    text: `${c.role} claimed ${xlm(c.amount)} XLM`,
                  })),
                ]}
              />
            </article>
          );
        })}
      </div>
      <div className="outside-after">
        <p>
          Until an estimate is final, and whenever it is disputed or cancelled, the feed has no
          price for it. This market would then refund everyone.{" "}
          <a href={onMain("#build")}>Use the feed in your own contract</a>.
        </p>
        <div className="quiet">
          <p>
            {source.project}’s author isn’t involved in First Print. We ran our own copy of the code
            published on testnet.
          </p>
          <p className="links">
            <Ext href={source.site}>{source.project}</Ext>
            <Ext href={ex.contract(d.hedge.market.id)}>Our copy of its market</Ext>
            <Ext href={explorer(feed).contract(idOf(feed, "feed"))}>Feed contract</Ext>
            <Ext href={`${REPO_URL}/blob/main/contracts/feed/src/lib.rs`}>Feed source</Ext>
          </p>
        </div>
      </div>
    </Fold>
  );
}
