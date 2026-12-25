import { useMemo } from "react";
import type { Market } from "@first-print/bindings/market";
import { settledOutcome } from "@first-print/chain/records";
import { readMarket } from "../chain";
import { explorer } from "../config";
import type { Deployment, MarketRecord } from "../data";
import { inUnits } from "../figures";
import { ruleName, utc, xlm } from "../format";
import { chance, otherMarkets } from "../next";
import { settledOn, verdictOf, type Verdict } from "../question";
import { useReadings, type Reading } from "../readings";
import { Ext, Fold, Stamp, Unread } from "./ui";

/** Why a market is void, by the answer it stored. */
function voided(a: Market["answer"]): string {
  const answer = a.tag === "Answered" ? a.values[0].tag : a.tag;
  if (answer === "Unavailable") return "The estimate it named was cancelled";
  if (answer === "Ready") return "Nobody had bet on the side that won";
  if (answer === "Failed") return "The oracle couldn’t answer by the deadline";
  return "It had no final value to settle on";
}

/**
 * How the market stands, and that in a sentence: from the contract, or from the run's record if it
 * can't be read.
 */
function outcomeOf(
  m: MarketRecord,
  chain: Reading<Market>,
  now: bigint,
): { is?: Verdict; text: string } {
  if (chain.state !== "ok") {
    const is = settledOutcome(m);
    if (is) return { is, text: "As recorded when it settled." };
    return { text: chain.state === "loading" ? "Reading the contract" : "" };
  }
  const is = verdictOf(chain.value);
  if (is === "VOID")
    return { is, text: `${voided(chain.value.answer)}, so everyone gets their stake back.` };
  if (is === "WAIT") {
    if (now >= m.resolve_by) {
      return {
        is,
        text: "Its deadline has passed, and anyone can settle it. It then pays on the final figure, or refunds everyone if there is none.",
      };
    }
    const closes =
      now < m.betting_closes_at
        ? `Betting closes ${utc(m.betting_closes_at)}.`
        : "Betting is closed.";
    return {
      is,
      text: `${closes} If the figure isn’t final by ${utc(m.resolve_by)}, everyone gets their stake back.`,
    };
  }
  const [value, label] = settledOn(chain.value) ?? [];
  const why =
    value === undefined ? "" : `The oracle answered ${label} ${inUnits(m.series, value)}, so `;
  return { is, text: `${why}${is} won.` };
}

/** What each side staked, and every transaction of the market. */
export function MarketSide({
  yes,
  no,
  txs,
}: {
  yes: bigint;
  no: bigint;
  txs: ReadonlyArray<{ href?: string; text: string }>;
}) {
  return (
    <div className="market-side">
      <div className="pools" aria-hidden="true">
        <span
          className="pool-yes"
          style={{ width: `${chance({ yes_pool: yes, no_pool: no })}%` }}
        />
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

function MarketRow({
  m,
  deployment,
  now,
}: {
  m: MarketRecord;
  deployment: Deployment;
  now: bigint;
}) {
  const chain = useReadings(
    useMemo(() => ({ [m.id]: () => readMarket(deployment, m.id) }), [deployment, m.id]),
  )(m.id);
  const ex = explorer(deployment);
  const sum = (side: "Yes" | "No") =>
    m.bets.filter((b) => b.side === side).reduce((t, b) => t + BigInt(b.amount), 0n);
  const yes = chain.state === "ok" ? chain.value.yes_pool : sum("Yes");
  const no = chain.state === "ok" ? chain.value.no_pool : sum("No");
  const { is, text } = outcomeOf(m, chain, now);

  return (
    <article
      className="market"
      aria-label={`${deployment.kind === "live" ? "live " : ""}market ${m.id}`}
    >
      <Stamp is={is} failed={chain.state === "failed"}>
        {is === "WAIT" ? "OPEN" : undefined}
      </Stamp>
      <div>
        <h3>{m.question}</h3>
        <p>
          Settles on: <strong>{ruleName(m.policy)}</strong>{" "}
          <span className="market-kind">
            {deployment.kind === "live" ? "Live market" : "Demo run, on figures already out"}
          </span>
        </p>
        <p>{text}</p>
        {chain.state === "failed" && <Unread what="The market" why={chain.why} />}
      </div>
      <MarketSide
        yes={yes}
        no={no}
        txs={[
          { href: ex.tx(m.create_tx), text: "created" },
          ...m.bets.map((b) => ({
            href: ex.tx(b.tx),
            text: `${b.role} bet ${xlm(b.amount)} XLM ${b.side.toUpperCase()}`,
          })),
          ...(m.settle?.tx ? [{ href: ex.tx(m.settle.tx), text: "settled" }] : []),
          ...m.claims.flatMap((c) =>
            c.tx
              ? [
                  {
                    href: ex.tx(c.tx),
                    text: `${c.role} ${is === "VOID" ? "refunded" : "claimed"} ${xlm(c.amount)} XLM`,
                  },
                ]
              : [],
          ),
        ]}
      />
    </article>
  );
}

export function Markets({ deployments, now }: { deployments: readonly Deployment[]; now: bigint }) {
  // Those on the next figures have a section of their own.
  const all = deployments.flatMap((d) => otherMarkets(d).map((m) => ({ d, m })));
  return (
    <Fold
      id="markets"
      title="Markets that named their version first"
      say={
        all.length ? `${all.length} on testnet, with every bet and payout` : "None in this build"
      }
    >
      <p className="fold-say">
        Each market fixed its rule when it opened on testnet. The same question can pay either side.
        If its figure is still disputed or missing at the deadline, everyone gets their stake back.
      </p>
      {all.length === 0 && (
        <p>{deployments.length ? "No markets yet." : "No deployment file in this build."}</p>
      )}
      <div>
        {all.map(({ d, m }) => (
          <MarketRow key={`${d.file}-${m.id}`} m={m} deployment={d} now={now} />
        ))}
      </div>
    </Fold>
  );
}
