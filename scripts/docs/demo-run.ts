/** What the last `pnpm demo` run settled, and what it tried and the contracts refused. */
import type { Deployment, MarketRecord } from "@first-print/chain";
import { HEDGE_OUTCOMES, coverOutcome, feedFigure } from "./examples";
import {
  ASKED,
  DEMO_PATH,
  answer,
  formatValue,
  isAttestedOnly,
  isoUtc,
  link,
  outcome,
  policy,
  table,
  writeTx,
  xlm,
} from "./format";
import type { Inputs } from "./inputs";

const HEDGE = "docs/EXAMPLES.md#a-market-built-for-token-prices";
const NO_RUN = `\`${DEMO_PATH}\` doesn't exist yet: run \`pnpm demo\`.`;

/** The calls that the contracts refused, each with its error and its failed transaction. */
function refusals(d: Deployment) {
  const why = new Map(d.txs.map((t) => [t.hash, t.refused]));
  return (d.demo_steps ?? []).flatMap(({ what, tx }) => {
    const error = tx && why.get(tx);
    return error ? [{ what, error, tx }] : [];
  });
}

/** Whether one of the README's first tables has this market already. */
const shown = (m: MarketRecord) => m.series === ASKED.series && m.period === ASKED.period;

/**
 * What settled in the last demo run, with the transaction of each. The README has the two markets on
 * one question.
 */
export function settledBlock(i: Inputs): string {
  const d = i.demo;
  if (!d) return NO_RUN;
  const rows: string[][] = [];
  const add = (what: string, version: string, came: string, tx: string | undefined) =>
    rows.push([what, version, came, writeTx(d, tx)]);
  const on = (series: string, a: { label: string; value: string }) =>
    `${a.label} ${formatValue(series, a.value)}`;
  for (const m of d.markets.filter((x) => x.settle && !shown(x))) {
    // The run itself says why a market refunded everyone.
    const said = d.demo_steps?.find((s) => s.tx === m.settle!.tx)?.outcome.replace(/^VOID: /, "");
    add(
      `Market: ${m.question}`,
      `\`${policy(m.policy)}\``,
      outcome(m) === "VOID"
        ? `**VOID**, everyone refunded${said ? `: ${said}` : ""}`
        : `**${outcome(m)}** on ${answer(m)}`,
      m.settle!.tx,
    );
  }
  for (const n of d.notes ?? []) {
    if (n.pay)
      add(
        `GDP-linked note on ${xlm(n.principal)} XLM`,
        `\`${policy(n.policy)}\``,
        `**${xlm(n.pay.amount)} XLM** on ${on(n.series, n.pay.answer)}`,
        n.pay.tx,
      );
  }
  for (const s of d.swaps ?? []) {
    if (s.settle)
      add(
        "Swap on the revision between the two notes",
        `\`${policy(s.from)}\`, \`${policy(s.to)}\``,
        `**${xlm(s.settle.amount)} XLM** on ${on(s.series, s.settle.from)} and ${on(s.series, s.settle.to)}`,
        s.settle.tx,
      );
  }
  for (const c of d.covers ?? []) {
    if (c.settle)
      add(
        `Cover on the answer to: ${c.question}${isAttestedOnly(c.series) ? " (attested-only figures)" : ""}`,
        [c.paid_on, ...c.later].map((p) => `\`${policy(p)}\``).join(", "),
        coverOutcome(c),
        c.settle.tx,
      );
  }
  for (const m of d.hedge?.markets ?? []) {
    if (m.resolve)
      add(
        `Our copy of [Stellar Hedge](${HEDGE}), another author's market, its code unchanged`,
        `\`${m.asset}\``,
        `${HEDGE_OUTCOMES[m.resolve.status] ?? m.resolve.status} on ${feedFigure(m.resolve.price)}`,
        m.resolve.tx,
      );
  }
  return [
    table(["Settled", "On which version", "Outcome", "Transaction"], rows),
    `The run's two markets on Q3 2026 are in the ${link("README", "README.md#the-problem")}. We opened and funded everything ourselves.`,
  ].join("\n\n");
}

/**
 * What the last demo run tried and the contracts refused, each a failed transaction on the ledger.
 */
export function refusedBlock(i: Inputs): string {
  const d = i.demo;
  if (!d) return NO_RUN;
  const tries = refusals(d);
  return tries.length
    ? table(
        ["Tried in that run", "The contract's answer", "Failed transaction"],
        tries.map((t) => [t.what, `\`${t.error}\``, writeTx(d, t.tx)]),
      )
    : "That run sent no call to be refused.";
}

/** The README's sentence on that run, with the way to the tables. */
export function runBlock(i: Inputs): string {
  const d = i.demo;
  if (!d) return NO_RUN;
  const errors = refusals(d).map((t) => `\`${t.error}\``);
  const cheated = errors.length
    ? ` It also sent ${errors.length} calls to cheat, and the contracts refused each one: ${errors.join(", ")}. The ${link("failed transactions", "docs/DEPLOYMENTS.md#what-was-refused")} stay on the ledger.`
    : "";
  return `The last \`pnpm demo\` run was on ${isoUtc(d.created_at)}, with ${d.txs.length} transactions. Besides the two markets ${link("at the top", "README.md#the-problem")}, it settled three more, two GDP-linked notes, a swap, cover and our copy of another author's market (${link("each with its transaction", "docs/DEPLOYMENTS.md#what-it-settled")}).${cheated}`;
}
