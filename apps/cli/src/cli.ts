#!/usr/bin/env -S npx tsx
/**
 * fp (SPEC §6.3). `fp verify` and `fp markets` need no keys and read the live
 * deployment by default. `fp settle` and `fp claim` sign with testnet keys, so
 * they default to the `pnpm demo` run whose keys are in .keys/ (FP_KEYS_DIR);
 * the live deployment's keys come from FP_MASTER_SEED.
 */
import { resolve } from "node:path";
import { Command } from "commander";
import { DEFAULT_HORIZON, bytesToHex, xlm } from "@first-print/core";
import {
  DeploymentFile,
  Keys,
  marketClient,
  oracleClient,
  read,
  send,
  writeNetwork,
} from "@first-print/chain";
import { SDF_ARCHIVE, repoRoot, runScan } from "@first-print/watcher";
import { postingsOnDate, renderResult, verifyPosting, type OracleRecordView } from "./verify";

const root = repoRoot();
const LIVE_DEPLOYMENT = "deployments/testnet-live.json";
/** The live oracle once it is deployed, otherwise the last `pnpm demo` run's. */
const DEFAULT_DEPLOYMENT =
  process.env.FP_DEPLOYMENT ?? (DeploymentFile.exists(resolve(root, LIVE_DEPLOYMENT)) ? LIVE_DEPLOYMENT : "deployments/testnet.json");
/** settle and claim sign with the keys `pnpm demo` wrote, so they default to that run. */
const DEMO_DEPLOYMENT = process.env.FP_DEPLOYMENT ?? "deployments/testnet.json";
const show = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));

/** The value inside a contract call's Result (send throws on an Err). */
const okValue = <T>(r: unknown): T => (r as { unwrap?: () => T }).unwrap?.() ?? (r as T);

/** A contract enum as text: {tag: "Resolved", values: [{tag: "No"}]} → "Resolved(No)". */
function enumText(v: unknown): string {
  if (v && typeof v === "object" && "tag" in v) {
    const { tag, values } = v as { tag: string; values?: unknown[] };
    return values?.length ? `${tag}(${values.map(enumText).join(", ")})` : tag;
  }
  return typeof v === "bigint" ? v.toString() : String(v);
}

function deployment(path: string): DeploymentFile | undefined {
  const full = resolve(root, path);
  return DeploymentFile.exists(full) ? DeploymentFile.load(full) : undefined;
}

function oracleReader(d: DeploymentFile) {
  const net = writeNetwork({ ...process.env, WRITE_NETWORK: d.data.network });
  const id = d.require("contracts").oracle?.id;
  if (!id) throw new Error(`${d.path} has no oracle`);
  const oracle = oracleClient(net, id);
  return {
    name: `${d.data.network} oracle ${id}`,
    readPeriod: async (series: string, period: number): Promise<OracleRecordView[]> => {
      const state = await read("period", oracle.period({ series, period })).catch((e: unknown) => {
        if ((e as Error).message.includes("SeriesUnknown")) return { vintages: [], skipped: [] };
        throw e;
      });
      return state.vintages.map((v) => ({
        label: v.input.label,
        attempt: v.attempt,
        value: v.input.value,
        releasedAt: v.input.released_at,
        docSha256: bytesToHex(v.input.doc_sha256),
        tier: v.input.anchor.tier.tag,
        anchorTx: bytesToHex(v.input.anchor.tx_hash),
        anchorLedger: v.input.anchor.ledger,
        anchorPostedAt: v.input.anchor.posted_at,
        status: v.status.tag,
        finalizesAt: v.finalizes_at,
      }));
    },
  };
}

const program = new Command().name("fp").description("First Print: version-aware settlement for official economic data");

program
  .command("verify")
  .description("independently check a Commerce posting: memo → BEA PDF → extraction → oracle record")
  .argument("<txOrDate>", "Commerce transaction hash, or a posting date YYYY-MM-DD")
  .option("--deployment <path>", "deployment file naming the oracle (default: the live one if it exists, else the demo's)", DEFAULT_DEPLOYMENT)
  .option("--no-oracle", "skip the comparison with the oracle")
  .option("--offline", "use the committed fixtures only")
  .option("--horizon <url>", "mainnet Horizon", process.env.HORIZON_PUBNET_URL ?? DEFAULT_HORIZON.pubnet)
  .option("--archive <url>", "history archive for postings older than Horizon keeps", SDF_ARCHIVE)
  .option("--json", "print JSON instead of a table")
  .action(async (arg: string, o: { deployment: string; oracle: boolean; offline?: boolean; horizon: string; archive: string; json?: boolean }) => {
    const hashes = /^\d{4}-\d{2}-\d{2}$/.test(arg) ? postingsOnDate(root, arg) : [arg];
    if (hashes.length === 0) throw new Error(`no official posting on ${arg} in the fixtures`);
    const d = o.oracle && !o.offline ? deployment(o.deployment) : undefined;
    if (o.oracle && !o.offline && !d) throw new Error(`${o.deployment} does not exist (--no-oracle skips the oracle check)`);
    const reader = d ? oracleReader(d) : undefined;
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
      console.log(o.json ? show({ tx_hash: r.txHash, ok: r.ok, rows: r.rows }) : renderResult(r));
    }
    process.exitCode = ok ? 0 : 1;
  });

program
  .command("scan")
  .description("scan the Commerce account on mainnet Horizon and rewrite fixtures/commerce/postings.json")
  .option("--horizon <url>", "mainnet Horizon", process.env.HORIZON_PUBNET_URL ?? DEFAULT_HORIZON.pubnet)
  .action(async (o: { horizon: string }) => {
    const { file } = await runScan({ horizon: o.horizon });
    for (const p of file.postings) console.log(`${p.posted_at}  ledger ${p.ledger}  memo ${p.memo_hex}  ${p.tx_hash}`);
  });

program
  .command("markets")
  .description("list the markets recorded in the deployment file with their state on chain")
  .option("--deployment <path>", "deployment file (default: the live one if it exists, else the demo's)", DEFAULT_DEPLOYMENT)
  .action(async (o: { deployment: string }) => {
    const d = deployment(o.deployment);
    if (!d) throw new Error(`${o.deployment} does not exist`);
    const net = writeNetwork({ ...process.env, WRITE_NETWORK: d.data.network });
    const market = marketClient(net, d.require("contracts").market!.id);
    console.log(`${o.deployment}: ${d.data.markets.length} market(s) on ${d.data.network}`);
    for (const m of d.data.markets) {
      const s = await read("market", market.market({ id: BigInt(m.id) }));
      console.log(`#${m.id} ${m.question}`);
      console.log(`    ${m.series} ${m.period} ${m.policy} ${m.cmp} ${m.threshold}; betting closes ${new Date(m.betting_closes_at * 1000).toISOString()}, resolve by ${new Date(m.resolve_by * 1000).toISOString()}`);
      console.log(`    state ${enumText(s.state)}, pools YES ${xlm(s.yes_pool)} XLM / NO ${xlm(s.no_pool)} XLM, oracle answer ${enumText(s.answer)}`);
    }
  });

function signer(d: DeploymentFile, role: string) {
  const keys = Keys.fromEnv({ root, requireMaster: d.data.key_source === "master-seed" });
  return keys.keypair(role);
}

program
  .command("settle")
  .description("settle a market once the oracle's answer is final (anyone may call it)")
  .argument("<id>", "market id")
  .option("--deployment <path>", "deployment file (default: the pnpm demo run's)", DEMO_DEPLOYMENT)
  .option("--role <role>", "key that pays the fee", "admin")
  .action(async (id: string, o: { deployment: string; role: string }) => {
    const d = deployment(o.deployment);
    if (!d) throw new Error(`${o.deployment} does not exist`);
    const net = writeNetwork({ ...process.env, WRITE_NETWORK: d.data.network });
    const { record, result } = await send(net, `settle #${id}`, marketClient(net, d.require("contracts").market!.id, signer(d, o.role)).settle({ id: BigInt(id) }));
    console.log(`settled #${id}: ${enumText(okValue(result))} ${record.explorer ?? record.hash}`);
  });

program
  .command("claim")
  .description("claim a payout (or refund, for a void market)")
  .argument("<id>", "market id")
  .option("--deployment <path>", "deployment file (default: the pnpm demo run's)", DEMO_DEPLOYMENT)
  .option("--role <role>", "bettor key", "bettor-yes")
  .action(async (id: string, o: { deployment: string; role: string }) => {
    const d = deployment(o.deployment);
    if (!d) throw new Error(`${o.deployment} does not exist`);
    const net = writeNetwork({ ...process.env, WRITE_NETWORK: d.data.network });
    const user = signer(d, o.role);
    const { record, result } = await send(net, `claim #${id}`, marketClient(net, d.require("contracts").market!.id, user).claim({ user: user.publicKey(), id: BigInt(id) }));
    console.log(`claimed #${id} for ${o.role}: ${xlm(okValue<bigint>(result))} XLM ${record.explorer ?? record.hash}`);
  });

program.parseAsync().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
