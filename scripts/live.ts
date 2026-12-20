/**
 * pnpm live <command>: deploys and runs the live testnet stack (PLAN M2/M3).
 * In GitHub Actions the keys come from the FP_MASTER_SEED secret; for a local
 * rehearsal pass --allow-file-keys with FP_KEYS_DIR and FP_DEPLOYMENT set to
 * scratch locations. Every id and hash this writes comes from a submitted
 * transaction.
 */
import { readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { Command } from "commander";
import { DEFAULT_HORIZON, SERIES, bytesToHex, sha256 } from "@first-print/core";
import {
  ACCOUNT_ROLES,
  DeploymentFile,
  Keys,
  LIVE_PARAMS,
  deployStack,
  fundAccounts,
  marketClient,
  nativeSac,
  openMarket,
  oracleClient,
  read,
  writeNetwork,
  type MarketSpec,
} from "@first-print/chain";
import { gdpVintage, prepareGdp, proposeVintage, repoRoot } from "@first-print/watcher";

const root = repoRoot();
const XLM = 10_000_000n;

/** The live market (PLAN §3 M2). SECOND printed 4.3; does THIRD hold at or above it? */
export const THIRD_MARKET: MarketSpec = {
  name: "us-gdp-2026q3-third-gte-4.3",
  question: "Will BEA's third estimate of Q3 2026 real GDP growth be ≥ 4.3%?",
  series: SERIES.US_REAL_GDP_SAAR.id,
  period: 20263,
  policy: { tag: "Label", values: ["THIRD"] },
  cmp: "Gte",
  threshold: 43n,
  scale: SERIES.US_REAL_GDP_SAAR.scale,
  bettingClosesAt: BigInt(Date.parse("2026-12-23T13:29:00Z") / 1000),
  resolveBy: BigInt(Date.parse("2026-12-28T12:00:00Z") / 1000),
  bets: [
    { role: "bettor-yes", side: "Yes", amount: 120n * XLM },
    { role: "bettor-no", side: "No", amount: 80n * XLM },
  ],
};

/** Q3 2026 vintages already posted by Commerce, proposed through the full pipeline. */
const LIVE_PDFS = ["fixtures/bea/gdp3q26-adv.pdf", "fixtures/bea/gdp3q26-2nd.pdf"];

interface Opts {
  deployment: string;
  allowFileKeys?: boolean;
  horizon: string;
}

const log = (msg: string) => console.log(`[${new Date().toISOString()}] ${msg}`);

function context(o: Opts) {
  const net = writeNetwork();
  const keys = Keys.fromEnv({ requireMaster: !o.allowFileKeys, root });
  const path = resolve(root, o.deployment);
  return { net, keys, path };
}

function loadOrCreate(o: Opts): { file: DeploymentFile; net: ReturnType<typeof writeNetwork>; keys: Keys } {
  const { net, keys, path } = context(o);
  const kind = o.allowFileKeys ? "rehearsal" : "live";
  if (DeploymentFile.exists(path)) {
    const file = DeploymentFile.load(path);
    if (file.data.network_passphrase !== net.passphrase) throw new Error(`${path} belongs to another network`);
    if (file.data.key_source !== keys.source) throw new Error(`${path} used ${file.data.key_source} keys, this run has ${keys.source}`);
    if (file.data.accounts.admin !== keys.publicKey("admin")) throw new Error(`${path} has another admin; wrong key source`);
    return { file, net, keys };
  }
  const accounts = Object.fromEntries(ACCOUNT_ROLES.map((r) => [r, keys.publicKey(r)]));
  const file = DeploymentFile.create(path, {
    kind,
    network: net.name,
    network_passphrase: net.passphrase,
    rpc_url: net.rpcUrl,
    key_source: keys.source,
    accounts,
    native_sac: nativeSac(net),
  });
  log(`created ${path}`);
  return { file, net, keys };
}

/** Reads the built wasm and checks it is the code the bindings were generated from. */
function builtWasm(): { oracle: Uint8Array; market: Uint8Array } {
  const out: Record<string, Uint8Array> = {};
  for (const name of ["oracle", "market"] as const) {
    const wasm = new Uint8Array(readFileSync(join(root, `target/wasm/fp_${name}.wasm`)));
    const header = readFileSync(join(root, `packages/bindings/src/${name}/index.ts`), "utf8");
    const expected = /sha256 ([0-9a-f]{64})/.exec(header)?.[1];
    const actual = bytesToHex(sha256(wasm));
    if (expected !== actual) {
      throw new Error(`target/wasm/fp_${name}.wasm is ${actual}, the bindings were generated from ${expected}; run pnpm gen:bindings`);
    }
    out[name] = wasm;
  }
  return out as { oracle: Uint8Array; market: Uint8Array };
}

async function cmdAccounts(o: Opts) {
  const { file, net, keys } = loadOrCreate(o);
  file.data.accounts = await fundAccounts(net, keys, ACCOUNT_ROLES, log);
  file.save();
}

async function cmdDeploy(o: Opts) {
  const { file, net, keys } = loadOrCreate(o);
  await fundAccounts(net, keys, ["admin"], log);
  await deployStack({ net, keys, file, wasm: builtWasm(), params: LIVE_PARAMS, log });
}

async function cmdPropose(o: Opts, pdfs: string[]) {
  const { file, net, keys } = loadOrCreate(o);
  const oracleId = file.require("contracts").oracle?.id;
  if (!oracleId) throw new Error("deploy first");
  const index = JSON.parse(readFileSync(join(root, "fixtures/bea/index.json"), "utf8")) as {
    entries: Array<{ sha256: string; url: string }>;
  };
  for (const p of pdfs) {
    const pdf = new Uint8Array(readFileSync(resolve(root, p)));
    const prep = await prepareGdp(pdf, { horizon: o.horizon, root });
    log(`${basename(p)}: ${prep.extraction.label} ${prep.extraction.period} = ${prep.extraction.value}, posting ${prep.posting.tx_hash}`);
    const v = gdpVintage(prep.extraction, prep.docSha256, prep.posting);
    const r = await proposeVintage({
      net,
      oracleId,
      submitter: keys.keypair("admin"),
      attestorSeeds: keys.attestorSeeds(),
      series: SERIES.US_REAL_GDP_SAAR.id,
      period: prep.extraction.period,
      vintage: v,
      log,
    });
    if (r.status === "proposed") {
      file.record(r.record);
      file.data.vintages.push({
        series: SERIES.US_REAL_GDP_SAAR.id,
        period: prep.extraction.period,
        label: v.label,
        attempt: r.attempt,
        value: v.value.toString(),
        released_at: Number(v.releasedAt),
        doc_sha256: prep.docSha256,
        tier: "GovAnchored",
        commerce_tx: prep.posting.tx_hash,
        source_url: index.entries.find((e) => e.sha256 === prep.docSha256)?.url,
        propose_tx: r.record.hash,
      });
      file.save();
    }
  }
}

async function cmdOpenMarket(o: Opts) {
  const { file, net, keys } = loadOrCreate(o);
  await fundAccounts(net, keys, THIRD_MARKET.bets.map((b) => b.role), log);
  await openMarket({ net, keys, file, spec: THIRD_MARKET, log });
}

async function cmdStatus(o: Opts) {
  const { path } = context(o);
  if (!DeploymentFile.exists(path)) {
    console.log(`${path}: no deployment yet`);
    return;
  }
  const { file, net } = loadOrCreate(o);
  const c = file.require("contracts");
  console.log(JSON.stringify({ oracle: c.oracle?.id, market: c.market?.id, network: net.name }, null, 2));
  if (!c.oracle) return;
  const oracle = oracleClient(net, c.oracle.id);
  const state = await read("period", oracle.period({ series: THIRD_MARKET.series, period: THIRD_MARKET.period }));
  for (const v of state.vintages) {
    console.log(`  ${v.input.label} attempt ${v.attempt}: value ${v.input.value} status ${v.status.tag} finalizes_at ${v.finalizes_at}`);
  }
  if (!c.market) return;
  const market = marketClient(net, c.market.id);
  for (const m of file.data.markets) {
    const s = await read("market", market.market({ id: BigInt(m.id) }));
    console.log(`  market #${m.id} ${m.name}: ${s.state.tag}, yes ${s.yes_pool} no ${s.no_pool}`);
  }
}

const program = new Command("live")
  .description("Deploy and operate the live First Print stack on testnet")
  .option("--deployment <path>", "deployment file", process.env.FP_DEPLOYMENT ?? "deployments/testnet-live.json")
  .option("--allow-file-keys", "use FP_KEYS_DIR keys instead of FP_MASTER_SEED (rehearsals only)")
  .option("--horizon <url>", "mainnet Horizon, for checking Commerce postings", process.env.HORIZON_PUBNET_URL ?? DEFAULT_HORIZON.pubnet);

const run = (fn: (o: Opts) => Promise<void>) => async () => fn(program.opts<Opts>());

program.command("accounts").description("create and fund the role accounts").action(run(cmdAccounts));
program.command("deploy").description("upload wasm, deploy oracle and market, register series").action(run(cmdDeploy));
program
  .command("propose")
  .description("hash, match, verify on Horizon, extract, attest and propose BEA PDFs")
  .argument("[pdfs...]", "PDF paths", LIVE_PDFS)
  .action(async (pdfs: string[]) => cmdPropose(program.opts<Opts>(), pdfs));
program.command("open-market").description("create the THIRD market and place the two bets").action(run(cmdOpenMarket));
program
  .command("bootstrap")
  .description("accounts, deploy, propose ADV and SECOND, open the market; safe to rerun")
  .action(
    run(async (o) => {
      await cmdAccounts(o);
      await cmdDeploy(o);
      await cmdPropose(o, LIVE_PDFS);
      await cmdOpenMarket(o);
      await cmdStatus(o);
    }),
  );
program.command("status").description("read contracts, Q3 2026 vintages and markets").action(run(cmdStatus));

program.parseAsync().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
