import { useMemo } from "react";
import type { Market } from "@first-print/bindings/market";
import { readMarket } from "../chain";
import { explorer } from "../config";
import { LABEL_NAMES, xlm, type Deployment, type MarketRecord } from "../data";
import { inUnits } from "../figures";
import { isNext } from "../next";
import { settledAs } from "../question";
import { useReadings, type Reading } from "../readings";
import { Ext, Fold, Stamp, Unread, utc, type Answer } from "./ui";

/** "FirstPrint", "Label(SECOND)" or "AsOf(1797…)", as the scripts record them, in words. */
export function ruleName(policy: string): string {
  if (policy === "FirstPrint") return "First print";
  const label = /^Label\((\w+)\)$/.exec(policy)?.[1];
  if (label) return LABEL_NAMES[label] ?? label;
  const asOf = /^AsOf\((\d+)\)$/.exec(policy)?.[1];
  return asOf ? `As of ${utc(Number(asOf))}` : policy;
}

/** Why a market is void, by the answer it stored. */
function voided(a: Market["answer"]): string {
  const answer = a.tag === "Answered" ? a.values[0].tag : a.tag;
  if (answer === "Unavailable") return "The estimate it named was cancelled";
  if (answer === "Ready") return "Nobody had bet on the side that won";
  if (answer === "Failed") return "The oracle couldn’t answer by the deadline";
  return "It had no final value to settle on";
}

/** How the market stands: a word for the stamp and a sentence, from the contract, or from the run's record if it can't be read. */
function outcome(m: MarketRecord, chain: Reading<Market>, now: bigint): { word: string; is?: Answer; text: string } {
  if (chain.state === "ok") {
    const { state: s, answer: a } = chain.value;
    if (s.tag === "Resolved") {
      const side = s.values[0].tag;
      const ready = a.tag === "Answered" && a.values[0].tag === "Ready" ? a.values[0].values : undefined;
      const why = ready ? `The oracle answered ${ready[1]} ${inUnits(m.series, ready[0])}, so ` : "";
      return { word: side.toUpperCase(), is: side === "Yes" ? "yes" : "no", text: `${why}${side.toUpperCase()} won.` };
    }
    if (s.tag === "Void") return { word: "VOID", is: "void", text: `${voided(a)}, so everyone gets their stake back.` };
    if (now >= m.resolve_by) {
      return { word: "OPEN", is: "wait", text: "Its deadline has passed, and anyone can settle it. It then pays on the final figure, or refunds everyone if there is none." };
    }
    const closes = now < m.betting_closes_at ? `Betting closes ${utc(m.betting_closes_at)}.` : "Betting is closed.";
    return { word: "OPEN", is: "wait", text: `${closes} If the figure isn’t final by ${utc(m.resolve_by)}, everyone gets their stake back.` };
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

function MarketRow({ m, deployment, now }: { m: MarketRecord; deployment: Deployment; now: bigint }) {
  const chain = useReadings(useMemo(() => ({ [m.id]: () => readMarket(deployment, m.id) }), [deployment, m.id]))(m.id);
  const ex = explorer(deployment);
  const sum = (side: "Yes" | "No") => m.bets.filter((b) => b.side === side).reduce((t, b) => t + BigInt(b.amount), 0n);
  const yes = chain.state === "ok" ? chain.value.yes_pool : sum("Yes");
  const no = chain.state === "ok" ? chain.value.no_pool : sum("No");
  const o = outcome(m, chain, now);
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
        {chain.state === "failed" && <Unread what="The market" why={chain.why} />}
      </div>
      <MarketSide
        yes={yes}
        no={no}
        txs={[
          { href: ex.tx(m.create_tx), text: "created" },
          ...m.bets.map((b) => ({ href: ex.tx(b.tx), text: `${b.role} bet ${xlm(b.amount)} XLM ${b.side.toUpperCase()}` })),
          ...(m.settle?.tx ? [{ href: ex.tx(m.settle.tx), text: "settled" }] : []),
          ...m.claims.flatMap((c) => (c.tx ? [{ href: ex.tx(c.tx), text: `${c.role} ${refunded ? "refunded" : "claimed"} ${xlm(c.amount)} XLM` }] : [])),
        ]}
      />
    </article>
  );
}

export function Markets({ deployments, now }: { deployments: readonly Deployment[]; now: bigint }) {
  const all = deployments.flatMap((d) => d.markets.filter((m) => !isNext(m)).map((m) => ({ d, m })));
  return (
    <Fold id="markets" title="Markets that named their version first" say={all.length ? `${all.length} on testnet, with every bet and payout` : "None in this build"}>
      <p className="fold-say">
        Each market fixed its rule when it opened on testnet. The same question can pay either side. If its figure is still disputed or
        missing at the deadline, everyone gets their stake back.
      </p>
      {all.length === 0 && <p>{deployments.length ? "No markets yet." : "No deployment file in this build."}</p>}
      <div>
        {all.map(({ d, m }) => (
          <MarketRow key={`${d.file}-${m.id}`} m={m} deployment={d} now={now} />
        ))}
      </div>
    </Fold>
  );
}
