#!/usr/bin/env -S npx tsx
/**
 * fp (SPEC §6.3). `fp verify` and `fp markets` need no keys and read the live
 * deployment by default. `fp settle` and `fp claim` sign with testnet keys, so
 * they default to the `pnpm demo` run whose keys are in .keys/ (FP_KEYS_DIR);
 * the live deployment's keys come from FP_MASTER_SEED.
 */
import { resolve } from "node:path";
import { Command } from "commander";
import { DEFAULT_HORIZON, xlm } from "@first-print/core";
import {
  ContractCallError,
  DeploymentFile,
  Keys,
  marketClient,
  oracleClient,
  read,
  rpcServer,
  send,
  writeNetwork,
  type Net,
} from "@first-print/chain";
import { SDF_ARCHIVE, repoRoot, runScan, showJson } from "@first-print/watcher";
import { describeMarket, enumText, type OracleReads } from "./markets";
import { signer } from "./signer";
import {
  postingsOnDate,
  recordView,
  renderResult,
  verifyPosting,
  type OracleRecordView,
} from "./verify";

const root = repoRoot();
const LIVE_DEPLOYMENT = "deployments/testnet-live.json";
/** The live oracle once it is deployed, otherwise the last `pnpm demo` run's. */
const DEFAULT_DEPLOYMENT =
  process.env.FP_DEPLOYMENT ??
  (DeploymentFile.exists(resolve(root, LIVE_DEPLOYMENT))
    ? LIVE_DEPLOYMENT
    : "deployments/testnet.json");
/** settle and claim sign with the keys `pnpm demo` wrote, so they default to that run. */
const DEMO_DEPLOYMENT = process.env.FP_DEPLOYMENT ?? "deployments/testnet.json";

/** A deployment file and the network that it is on. */
function open(path: string): { d: DeploymentFile; net: Net } {
  const full = resolve(root, path);
  if (!DeploymentFile.exists(full)) throw new Error(`${path} does not exist`);
  const d = DeploymentFile.load(full);
  return { d, net: writeNetwork({ ...process.env, WRITE_NETWORK: d.data.network }) };
}

/** Our keys for that deployment. The live one's come from FP_MASTER_SEED only. */
const keysOf = (d: DeploymentFile) =>
  Keys.fromEnv({ root, requireMaster: d.data.key_source === "master-seed" });

function oracleReader(path: string) {
  const { d, net } = open(path);
  const { id } = d.contract("oracle");
  const oracle = oracleClient(net, id);
  return {
    name: `${d.data.network} oracle ${id}`,
    readPeriod: async (series: string, period: number): Promise<OracleRecordView[]> => {
      try {
        return (await read("period", oracle.period({ series, period }))).vintages.map(recordView);
      } catch (e) {
        // An oracle that was never told of the series has no record in it either.
        if (e instanceof ContractCallError && e.contractError === "SeriesUnknown") return [];
        throw e;
      }
    },
  };
}

const program = new Command()
  .name("fp")
  .description("First Print: version-aware settlement for official economic data");

program
  .command("verify")
  .description(
    "independently check a Commerce posting: memo → BEA PDF → extraction → oracle record",
  )
  .argument("<txOrDate>", "Commerce transaction hash, or a posting date YYYY-MM-DD")
  .option(
    "--deployment <path>",
    "deployment file naming the oracle (default: the live one if it exists, else the demo's)",
    DEFAULT_DEPLOYMENT,
  )
  .option("--no-oracle", "skip the comparison with the oracle")
  .option("--offline", "use the committed fixtures only")
  .option(
    "--horizon <url>",
    "mainnet Horizon",
    process.env.HORIZON_PUBNET_URL ?? DEFAULT_HORIZON.pubnet,
  )
  .option("--archive <url>", "history archive for postings older than Horizon keeps", SDF_ARCHIVE)
  .option("--json", "print JSON instead of a table")
  .action(
    async (
      arg: string,
      o: {
        deployment: string;
        oracle: boolean;
        offline?: boolean;
        horizon: string;
        archive: string;
        json?: boolean;
      },
    ) => {
      const hashes = /^\d{4}-\d{2}-\d{2}$/.test(arg)
        ? await postingsOnDate(root, arg, o.offline ? undefined : o.horizon)
        : [arg];
      if (hashes.length === 0)
        throw new Error(
          `no official posting on ${arg} ${o.offline ? "in the fixtures" : "in the fixtures or on Horizon"}`,
        );
      const reader = o.oracle && !o.offline ? oracleReader(o.deployment) : undefined;
      let ok = true;
      for (const h of hashes) {
        const r = await verifyPosting(h, {
          root,
          horizon: o.horizon,
          archive: o.archive,
          offline: o.offline,
          readPeriod: reader?.readPeriod,
          oracleName: reader?.name,
        });
        ok &&= r.ok;
        console.log(
          o.json ? showJson({ tx_hash: r.txHash, ok: r.ok, rows: r.rows }) : renderResult(r),
        );
      }
      process.exitCode = ok ? 0 : 1;
    },
  );

program
  .command("scan")
  .description(
    "scan the Commerce account on mainnet Horizon and rewrite fixtures/commerce/postings.json",
  )
  .option(
    "--horizon <url>",
    "mainnet Horizon",
    process.env.HORIZON_PUBNET_URL ?? DEFAULT_HORIZON.pubnet,
  )
  .action(async (o: { horizon: string }) => {
    const { postings } = await runScan({ horizon: o.horizon });
    for (const p of postings)
      console.log(`${p.posted_at}  ledger ${p.ledger}  memo ${p.memo_hex}  ${p.tx_hash}`);
  });

program
  .command("markets")
  .description(
    "list a deployment's markets with their state on chain, and check the oracle's answer to each against its records",
  )
  .option(
    "--deployment <path>",
    "deployment file (default: the live one if it exists, else the demo's)",
    DEFAULT_DEPLOYMENT,
  )
  .action(async (o: { deployment: string }) => {
    const { d, net } = open(o.deployment);
    const market = marketClient(net, d.contract("market").id);
    const oracle = oracleClient(net, d.contract("oracle").id);
    const reads: OracleReads = {
      resolve: (series, period, policy) =>
        read("resolve", oracle.resolve({ series, period, policy })),
      period: (series, period) => read("period", oracle.period({ series, period })),
      labels: async (id) => (await read("series", oracle.series({ id }))).labels,
      asOfGrace: async () => (await read("config", oracle.config())).as_of_grace,
      now: async () => BigInt((await rpcServer(net).getLatestLedger()).closeTime),
    };
    console.log(`${o.deployment}: ${d.data.markets.length} market(s) on ${d.data.network}`);
    const described = d.data.markets.map(async (m) =>
      describeMarket(m, await read("market", market.market({ id: BigInt(m.id) })), reads),
    );
    for (const { lines, ok } of await Promise.all(described)) {
      console.log(lines.join("\n"));
      if (!ok) process.exitCode = 1;
    }
  });

program
  .command("settle")
  .description("settle a market once the oracle's answer is final (anyone may call it)")
  .argument("<id>", "market id")
  .option("--deployment <path>", "deployment file (default: the pnpm demo run's)", DEMO_DEPLOYMENT)
  .option("--role <role>", "key that pays the fee", "admin")
  .action(async (id: string, o: { deployment: string; role: string }) => {
    const { d, net } = open(o.deployment);
    const market = marketClient(net, d.contract("market").id, signer(d.data, o.role, keysOf(d)));
    const { record, result } = await send(net, `settle #${id}`, market.settle({ id: BigInt(id) }));
    console.log(`settled #${id}: ${enumText(result)} ${record.explorer ?? record.hash}`);
  });

program
  .command("claim")
  .description("claim a payout (or refund, for a void market)")
  .argument("<id>", "market id")
  .option("--deployment <path>", "deployment file (default: the pnpm demo run's)", DEMO_DEPLOYMENT)
  .option("--role <role>", "bettor key", "bettor-yes")
  .action(async (id: string, o: { deployment: string; role: string }) => {
    const { d, net } = open(o.deployment);
    const user = signer(d.data, o.role, keysOf(d));
    const { record, result } = await send(
      net,
      `claim #${id}`,
      marketClient(net, d.contract("market").id, user).claim({
        user: user.publicKey(),
        id: BigInt(id),
      }),
    );
    console.log(
      `claimed #${id} for ${o.role}: ${xlm(result)} XLM ${record.explorer ?? record.hash}`,
    );
  });

program.parseAsync().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
