/**
 * The generated parts of README.md: the problem (docs/paris.ts, docs/overview.ts), what GitHub has
 * confirmed (docs/witness.ts), how to ask the live oracle (docs/asking.ts), then what is deployed
 * and what has settled on it. The files in docs/ make the longer tables of the other documents.
 */
import type { Deployment, MarketRecord } from "@first-print/chain";
import { SERIES } from "@first-print/core";
import { askBlock } from "./docs/asking";
import { HEDGE_OUTCOMES, coverOutcome, feedFigure, snippet } from "./docs/examples";
import {
  ASKED,
  isAttestedOnly,
  DEMO_PATH,
  LIVE_PATH,
  answer,
  contract,
  formatValue,
  isoUtc,
  outcome,
  policy,
  table,
  writeTx,
  xlm,
} from "./docs/format";
import type { Inputs } from "./docs/inputs";
import {
  audienceBlock,
  casesBlock,
  oftenBlock,
  policiesBlock,
  problemBlock,
  stellarBlock,
} from "./docs/overview";
import { parisBlock } from "./docs/paris";
import { witnessBlock } from "./docs/witness";

const HEDGE = "docs/EXAMPLES.md#a-market-built-for-token-prices";

/** The contracts on testnet. */
export function contractsBlock(i: Inputs): string {
  const { live, open, demo } = i;
  if (!live) return `\`${LIVE_PATH}\` doesn't exist yet: the live deployment hasn't run.`;
  const row = (
    d: Deployment | undefined,
    key: "oracle" | "witness" | "market" | "feed" | "cover" | "aid",
    name: string,
  ) => {
    const c = d?.contracts?.[key];
    return d && c ? [[name, contract(d, c.id), writeTx(d, c.deploy_tx)]] : [];
  };
  return table(
    ["Contract on testnet", "ID", "Deployed in"],
    [
      ...row(live, "oracle", "**Live oracle**"),
      ...row(live, "witness", "**Live witness**, which asks GitHub"),
      ...row(live, "aid", "**Live bets on Paris and storm aid**"),
      ...row(live, "market", "**Live market**"),
      ...row(live, "feed", "**Live price feed** (SEP-40)"),
      ...row(live, "cover", "**Live revision cover**"),
      ...row(open, "oracle", "Oracle whose keys are public"),
      ...row(open, "witness", "Witness of that oracle"),
      ...row(demo, "oracle", "Oracle of the last `pnpm demo` run"),
      ...row(demo, "market", "Market of that run"),
    ],
  );
}

/** Whether the table that the README opens with has this market already. */
const shown = (m: MarketRecord) => m.series === ASKED.series && m.period === ASKED.period;

/**
 * What else settled in the last demo run, with the transaction of each. One of the README's first
 * tables has the two markets on one question.
 */
export function settledBlock(i: Inputs): string {
  const d = i.demo;
  if (!d) return `\`${DEMO_PATH}\` doesn't exist yet: run \`pnpm demo\`.`;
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
    table(
      ["Also settled in the last `pnpm demo` run", "On which version", "Outcome", "Transaction"],
      rows,
    ),
    `That run was on ${isoUtc(d.created_at)}, with ${d.txs.length} transactions.`,
  ].join("\n\n");
}

/**
 * What the last demo run tried and the contracts refused, each a failed transaction on the ledger.
 */
export function refusedBlock(i: Inputs): string {
  const d = i.demo;
  if (!d) return `\`${DEMO_PATH}\` doesn't exist yet: run \`pnpm demo\`.`;
  const why = new Map(d.txs.map((t) => [t.hash, t.refused]));
  const rows = (d.demo_steps ?? []).flatMap((s) => {
    const error = s.tx && why.get(s.tx);
    return error ? [[s.what, `\`${error}\``, writeTx(d, s.tx)]] : [];
  });
  return rows.length
    ? table(["Tried in that run", "The contract's answer", "Failed transaction"], rows)
    : "That run sent no call to be refused.";
}

/** The way back from the live oracle's code on testnet to the build GitHub attested. */
export function codeBlock(i: Inputs): string {
  const oracle = i.live?.contracts?.oracle?.id;
  const hash = i.live?.wasm?.oracle?.sha256;
  if (!oracle || !hash) return "No live oracle yet.";
  return [
    [
      "```bash",
      `stellar contract fetch --network testnet --id ${oracle} --out-file oracle.wasm`,
      "```",
    ].join("\n"),
    ["```bash", "gh attestation verify oracle.wasm --repo bilgin-kocak/first-print", "```"].join(
      "\n",
    ),
    `The live oracle's code is \`${hash}\`, and the second command prints \`✓ Verification succeeded!\` for it.`,
  ].join("\n\n");
}

/**
 * What the oracle's two sides cost in network fees: writing a figure down, and settling on it. In
 * XLM, rounded up.
 */
export function feesBlock(i: Inputs): string {
  const most = (operation: string) => {
    const fees =
      i.costs?.transactions
        .filter((t) => t.operation === operation)
        .map((t) => Number(t.fee_charged_stroops)) ?? [];
    if (fees.length === 0) throw new Error(`docs/costs.json has no “${operation}”`);
    return (Math.ceil(Math.max(...fees) / 1e5) / 100).toFixed(2);
  };
  // Growth and inflation, each with its estimates of four quarters.
  const { US_REAL_GDP_SAAR: growth, US_PCE_PRICES_SAAR: prices } = SERIES;
  const records = 4 * (growth.labels.length + prices.labels.length);
  const year = Math.ceil(10 * records * Number(most("propose"))) / 10;
  return `In the last \`pnpm demo\` run, the network charged at most **${most("propose")} XLM** to record a figure and **${most("settle")} XLM** to settle a market on it ([every operation](docs/COSTS.md)). US growth and inflation are ${records} records a year, about ${year} XLM at those fees.`;
}

export const readmeBlocks = (i: Inputs): Record<string, string> => ({
  audience: audienceBlock(i),
  paris: parisBlock(i),
  often: oftenBlock(i),
  problem: problemBlock(i),
  cases: casesBlock(i),
  stellar: stellarBlock(i),
  policies: policiesBlock(i),
  witness: witnessBlock(i),
  integration: snippet(i.examples.aid, "examples/aid/src/lib.rs"),
  ask: askBlock(i),
  fees: feesBlock(i),
  contracts: contractsBlock(i),
  settled: settledBlock(i),
  refused: refusedBlock(i),
  code: codeBlock(i),
});
