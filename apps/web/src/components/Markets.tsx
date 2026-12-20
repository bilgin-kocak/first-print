import { useEffect, useState } from "react";
import type { Market } from "@first-print/bindings/market";
import { readMarket } from "../chain";
import { explorer } from "../config";
import { GDP, LABEL_NAMES, periodName, scaled, xlm, type Deployment, type MarketRecord } from "../data";
import { Badge, Ext, Hash, utc, type Tone } from "./ui";

const CMP: Record<string, string> = { Gt: ">", Gte: "≥", Lt: "<", Lte: "≤" };

/** "FirstPrint", "Label(SECOND)" or "AsOf(1797…)" as the scripts record them. */
export function policyBadge(policy: string): { text: string; title: string } {
  if (policy === "FirstPrint") return { text: "First print", title: "Settles on the first estimate published, whatever comes later" };
  const label = /^Label\((\w+)\)$/.exec(policy)?.[1];
  if (label) return { text: `Label: ${label}`, title: `Settles only on the ${LABEL_NAMES[label] ?? label}` };
  const asOf = /^AsOf\((\d+)\)$/.exec(policy)?.[1];
  if (asOf) return { text: `As of ${utc(Number(asOf))}`, title: "Settles on the latest final version released by that time" };
  return { text: policy, title: policy };
}

type ChainMarket = { state: "loading" } | { state: "ok"; market: Market } | { state: "error"; error: string };

function outcome(m: MarketRecord, chain: ChainMarket): { text: string; tone: Tone; answer?: string } {
  if (chain.state === "ok") {
    const s = chain.market.state;
    const a = chain.market.answer;
    const answer =
      a.tag === "Answered"
        ? a.values[0].tag === "Ready"
          ? `${a.values[0].values[1]} ${scaled(a.values[0].values[0], GDP.scale)}%`
          : a.values[0].tag
        : a.tag === "Failed"
          ? "oracle call failed"
          : undefined;
    if (s.tag === "Resolved") return { text: `Resolved ${s.values[0].tag.toUpperCase()}`, tone: s.values[0].tag === "Yes" ? "good" : "bad", answer };
    if (s.tag === "Void") return { text: "Void: everyone refunded", tone: "warn", answer };
    return { text: "Open", tone: "info" };
  }
  if (m.settle) {
    const parsed = JSON.parse(m.settle.state) as { tag: string; values?: Array<{ tag: string }> };
    if (parsed.tag === "Resolved") return { text: `Resolved ${parsed.values?.[0]?.tag.toUpperCase() ?? ""}`, tone: "neutral" };
    return { text: parsed.tag, tone: "neutral" };
  }
  return { text: chain.state === "loading" ? "reading…" : "unknown", tone: "neutral" };
}

function MarketCard({ m, deployment }: { m: MarketRecord; deployment: Deployment }) {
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
  const total = yes + no;
  const pct = total > 0n ? Number((yes * 1000n) / total) / 10 : 50;
  const policy = policyBadge(m.policy);
  const o = outcome(m, chain);

  return (
    <article className="card market" aria-label={`market ${m.id}`}>
      <header>
        <span className="muted small">
          #{m.id} · {m.name}
        </span>
        <span title={policy.title}>
          <Badge tone="info">{policy.text}</Badge>
        </span>
      </header>
      <h3>{m.question}</h3>
      <p className="muted small">
        YES if {periodName(m.period)} {CMP[m.cmp] ?? m.cmp} {scaled(m.threshold, GDP.scale)}%. Betting{" "}
        {m.betting_closes_at * 1000 > Date.now() ? "closes" : "closed"}{" "}
        {utc(m.betting_closes_at)}; void if unresolved by {utc(m.resolve_by)}.
      </p>
      <div className="pools" aria-label="pools">
        <div className="bar">
          <span className="yes" style={{ width: `${pct}%` }} />
        </div>
        <div className="pool-labels">
          <span>YES {xlm(yes)} XLM</span>
          <span>NO {xlm(no)} XLM</span>
        </div>
      </div>
      <p className="outcome">
        <Badge tone={o.tone}>{o.text}</Badge> {o.answer && <span className="muted">oracle answer: {o.answer}</span>}
      </p>
      {chain.state === "error" && <p className="warn small">Market read failed: {chain.error}</p>}
      <ul className="txs">
        <li>
          <Ext href={ex.tx(m.create_tx)}>created</Ext> <Hash value={m.create_tx} chars={6} />
        </li>
        {m.bets.map((b) => (
          <li key={b.tx}>
            <Ext href={ex.tx(b.tx)}>
              {b.role} bet {xlm(b.amount)} XLM {b.side.toUpperCase()}
            </Ext>
          </li>
        ))}
        {m.settle?.tx && (
          <li>
            <Ext href={ex.tx(m.settle.tx)}>settled</Ext> <Hash value={m.settle.tx} chars={6} />
          </li>
        )}
        {m.claims.map((c) => (
          <li key={c.tx}>
            <Ext href={ex.tx(c.tx)}>
              {c.role} {o.text.startsWith("Void") ? "refunded" : "claimed"} {xlm(c.amount)} XLM
            </Ext>
          </li>
        ))}
      </ul>
    </article>
  );
}

export function Markets({ deployment }: { deployment?: Deployment }) {
  return (
    <section id="markets" aria-labelledby="markets-h">
      <h2 id="markets-h">Markets</h2>
      <p className="lede">
        Pari-mutuel demo markets that settle through the oracle. Each names its settlement policy up front, so the same
        question can have opposite answers on different versions of the same statistic.
      </p>
      {!deployment && <p className="muted">No deployment file in this build.</p>}
      {deployment && deployment.markets.length === 0 && <p className="muted">No markets in {deployment.file} yet.</p>}
      <div className="grid">
        {deployment?.markets.map((m) => (
          <MarketCard key={`${deployment.file}-${m.id}`} m={m} deployment={deployment} />
        ))}
      </div>
    </section>
  );
}
