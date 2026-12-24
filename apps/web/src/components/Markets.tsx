import { useEffect, useState } from "react";
import type { Market } from "@first-print/bindings/market";
import { readMarket } from "../chain";
import { explorer } from "../config";
import { GDP, LABEL_NAMES, scaled, xlm, type Deployment, type MarketRecord } from "../data";
import { isNext } from "../next";
import { settledAs } from "../question";
import { Ext, Stamp, Status, utc, type Answer } from "./ui";

/** "FirstPrint", "Label(SECOND)" or "AsOf(1797…)", as the scripts record them, in words. */
export function ruleName(policy: string): string {
  if (policy === "FirstPrint") return "First print";
  const label = /^Label\((\w+)\)$/.exec(policy)?.[1];
  if (label) return LABEL_NAMES[label] ?? label;
  const asOf = /^AsOf\((\d+)\)$/.exec(policy)?.[1];
  return asOf ? `As of ${utc(Number(asOf))}` : policy;
}

type ChainMarket = { state: "loading" } | { state: "ok"; market: Market } | { state: "error"; error: string };

/** How the market stands: a word for the stamp and a sentence, from the contract, or from the run's record if it can't be read. */
function outcome(m: MarketRecord, chain: ChainMarket): { word: string; is?: Answer; text: string } {
  if (chain.state === "ok") {
    const s = chain.market.state;
    const a = chain.market.answer;
    if (s.tag === "Resolved") {
      const side = s.values[0].tag;
      const ready = a.tag === "Answered" && a.values[0].tag === "Ready" ? a.values[0].values : undefined;
      const why = ready ? `The oracle answered ${ready[1]} ${scaled(ready[0], GDP.scale)}%, so ` : "";
      return { word: side.toUpperCase(), is: side === "Yes" ? "yes" : "no", text: `${why}${side.toUpperCase()} was paid.` };
    }
    if (s.tag === "Void") {
      const cancelled = a.tag === "Answered" && a.values[0].tag === "Unavailable";
      const why = cancelled ? "The estimate it named was cancelled" : "It had no final value to settle on";
      return { word: "VOID", is: "void", text: `${why}, so everyone was refunded.` };
    }
    const closes = m.betting_closes_at * 1000 > Date.now() ? `Betting closes ${utc(m.betting_closes_at)}.` : "Betting is closed.";
    return { word: "OPEN", is: "wait", text: `${closes} If the figure isn’t final by ${utc(m.resolve_by)}, everyone is refunded.` };
  }
  const word = settledAs(m);
  if (word) return { word, is: ({ YES: "yes", NO: "no", VOID: "void" } as const)[word], text: "As recorded when it settled." };
  return { word: chain.state === "loading" ? "…" : "?", text: chain.state === "loading" ? "Reading the contract" : "" };
}

/** What each side staked, and every transaction of the market. */
export function MarketSide({ yes, no, txs }: { yes: bigint; no: bigint; txs: ReadonlyArray<{ href?: string; text: string }> }) {
  const total = yes + no;
  const pct = total > 0n ? Number((yes * 1000n) / total) / 10 : 50;
  return (
    <div className="market-side">
      <div className="pools" aria-hidden="true">
        <span className="pool-yes" style={{ width: `${pct}%` }} />
        <span className="pool-no" />
      </div>
      <p className="pool-labels">
        <span>YES {xlm(yes)} XLM</span>
        <span>NO {xlm(no)} XLM</span>
      </p>
      <details>
        <summary>{txs.length} transactions</summary>
        <ul>
          {txs.map((t, i) => (
            <li key={i}>
              <Ext href={t.href}>{t.text}</Ext>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function MarketRow({ m, deployment }: { m: MarketRecord; deployment: Deployment }) {
  const [chain, setChain] = useState<ChainMarket>({ state: "loading" });
  const ex = explorer(deployment);
  useEffect(() => {
    let live = true;
    readMarket(deployment, m.id).then(
      (market) => live && setChain({ state: "ok", market }),
      (e: Error) => live && setChain({ state: "error", error: e.message }),
    );
    return () => {
      live = false;
    };
  }, [deployment, m.id]);

  const sum = (side: "Yes" | "No") => m.bets.filter((b) => b.side === side).reduce((t, b) => t + BigInt(b.amount), 0n);
  const yes = chain.state === "ok" ? chain.market.yes_pool : sum("Yes");
  const no = chain.state === "ok" ? chain.market.no_pool : sum("No");
  const o = outcome(m, chain);
  const refunded = o.is === "void";

  return (
    <article className="market" aria-label={`${deployment.kind === "live" ? "live " : ""}market ${m.id}`}>
      <Stamp is={o.is}>{o.word}</Stamp>
      <div>
        <h3>{m.question}</h3>
        <p>
          Settles on: <strong>{ruleName(m.policy)}</strong>
          <span className="market-kind">{deployment.kind === "live" ? "Live market" : "Demo run, on figures already out"}</span>
        </p>
        <p>{o.text}</p>
        {chain.state === "error" && (
          <p>
            <Status tone="warn">Market read failed: {chain.error}</Status>
          </p>
        )}
      </div>
      <MarketSide
        yes={yes}
        no={no}
        txs={[
          { href: ex.tx(m.create_tx), text: "created" },
          ...m.bets.map((b) => ({ href: ex.tx(b.tx), text: `${b.role} bet ${xlm(b.amount)} XLM ${b.side.toUpperCase()}` })),
          ...(m.settle?.tx ? [{ href: ex.tx(m.settle.tx), text: "settled" }] : []),
          ...m.claims.map((c) => ({ href: ex.tx(c.tx), text: `${c.role} ${refunded ? "refunded" : "claimed"} ${xlm(c.amount)} XLM` })),
        ]}
      />
    </article>
  );
}

export function Markets({ deployments }: { deployments: readonly Deployment[] }) {
  const all = deployments.flatMap((d) => d.markets.filter((m) => !isNext(m)).map((m) => ({ d, m })));
  return (
    <section id="markets" className="band" aria-labelledby="markets-h">
      <div className="wrap">
        <div className="say">
          <h2 id="markets-h">Markets that named their version first</h2>
          <p>
            Each market fixed its rule when it opened on testnet. The same question can pay either side. If its figure is still
            disputed or missing at the deadline, everyone is refunded.
          </p>
        </div>
        {all.length === 0 && <p>{deployments.length ? "No markets yet." : "No deployment file in this build."}</p>}
        <div>
          {all.map(({ d, m }) => (
            <MarketRow key={`${d.file}-${m.id}`} m={m} deployment={d} />
          ))}
        </div>
      </div>
    </section>
  );
}
