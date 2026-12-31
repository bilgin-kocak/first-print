/**
 * The generated parts of README.md: the problem (docs/paris.ts, docs/overview.ts), what GitHub has
 * confirmed (docs/witness.ts), how to ask the live oracle (docs/asking.ts), then what is deployed
 * and what the last demo run did (docs/demo-run.ts). The files in docs/ make the longer tables of
 * the other documents.
 */
import type { Deployment } from "@first-print/chain";
import { SERIES } from "@first-print/core";
import { askBlock } from "./docs/asking";
import { runBlock } from "./docs/demo-run";
import { snippet } from "./docs/examples";
import { LIVE_PATH, contract, table, writeTx } from "./docs/format";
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
  run: runBlock(i),
  code: codeBlock(i),
});
