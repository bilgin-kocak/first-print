/**
 * pnpm live <command>: deploys and runs the live testnet stack (PLAN M2/M3).
 * In GitHub Actions the keys come from the FP_MASTER_SEED secret; for a local
 * rehearsal pass --allow-file-keys with FP_KEYS_DIR, FP_DEPLOYMENT and
 * FP_CAPTURE_DIR set to scratch locations. Every id and hash this writes comes from a submitted
 * transaction.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { Command } from "commander";
import { DEFAULT_HORIZON, SERIES, type OfficialPosting } from "@first-print/core";
import {
  ACCOUNT_ROLES,
  DeploymentFile,
  Keys,
  LIVE_PARAMS,
  deployFeed,
  deployStack,
  fundAccounts,
  loadBuiltWasm,
  marketClient,
  nativeSac,
  openMarket,
  oracleClient,
  read,
  registerSeries,
  writeNetwork,
  type MarketSpec,
  type Net,
} from "@first-print/chain";
import type { ReleaseFigure } from "@first-print/core/extract";
import type { DownloadedPdf } from "@first-print/watcher";
import {
  PdfMatcher,
  expectedGdpPdfUrls,
  officialPostingsSince,
  proposeDocument,
  proposePayems,
  repoRoot,
  settleAndClaim,
  watchLoop,
  type OpsContext,
} from "@first-print/watcher";
import { loadLaborIndex } from "./labor-fixtures";
import { AWAITED, openDeadlines, watchIsDone } from "./live-state";

const root = repoRoot();
const XLM = 10_000_000n;

/** The live market (PLAN §3 M2). SECOND printed 4.3; does THIRD hold at or above it? */
export const THIRD_MARKET: MarketSpec = {
  name: "us-gdp-2026q3-third-gte-4.3",
  question: "Will BEA's third estimate of Q3 2026 real GDP growth be ≥ 4.3%?",
  series: AWAITED.series,
  period: AWAITED.period,
  policy: { tag: "Label", values: [AWAITED.label] },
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

/**
 * Every GDP release Commerce has posted inside Horizon's retention window
 * (Q4 2025 to Q3 2026 SECOND), proposed through the full pipeline (SPEC M3:
 * "Q3 ADV and SECOND, and Q1/Q2 if verified"). Q2 2025 is left out: its
 * advance estimate predates the postings, and label order needs it. Q3 2025
 * used the INITIAL/UPDATED labels, which the series does not have.
 */
const LIVE_PDFS = [
  "gdp4q25-adv.pdf",
  "gdp4q25-2nd.pdf",
  "gdp4q25-3rd.pdf",
  "gdp1q26-adv.pdf",
  "gdp1q26-2nd.pdf",
  "gdp1q26-3rd.pdf",
  "gdp2q26-adv.pdf",
  "gdp2q26-2nd.pdf",
  "gdp2q26-3rd.pdf",
  "gdp3q26-adv.pdf",
  "gdp3q26-2nd.pdf",
].map((f) => `fixtures/bea/${f}`);

interface Opts {
  deployment: string;
  allowFileKeys?: boolean;
  horizon: string;
}

const log = (msg: string) => console.log(`[${new Date().toISOString()}] ${msg}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

/**
 * The watch window. Commerce has posted 0.5–28.5 h after a release (SPEC §3.3), but US federal
 * offices closed on Dec 24, 2026 and reopen on Monday, Dec 28 (PLAN C23).
 */
const WATCH = { since: "2026-12-23T00:00:00Z", from: "2026-12-23T13:25:00Z", until: "2026-12-29T18:30:00Z" };

function context(o: Opts) {
  const net = writeNetwork();
  const keys = Keys.fromEnv({ requireMaster: !o.allowFileKeys, root });
  const path = resolve(root, o.deployment);
  return { net, keys, path };
}

function loadOrCreate(o: Opts, create = false): { file: DeploymentFile; net: ReturnType<typeof writeNetwork>; keys: Keys } {
  const { net, keys, path } = context(o);
  const kind = o.allowFileKeys ? "rehearsal" : "live";
  if (DeploymentFile.exists(path)) {
    const file = DeploymentFile.load(path);
    if (file.data.network_passphrase !== net.passphrase) throw new Error(`${path} belongs to another network`);
    if (file.data.key_source !== keys.source) throw new Error(`${path} used ${file.data.key_source} keys, this run has ${keys.source}`);
    if (file.data.accounts.admin !== keys.publicKey("admin")) throw new Error(`${path} has another admin; wrong key source`);
    return { file, net, keys };
  }
  if (!create) throw new Error(`${path} does not exist; run accounts or deploy first`);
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
async function cmdAccounts(o: Opts) {
  const { file, net, keys } = loadOrCreate(o, true);
  file.data.accounts = await fundAccounts(net, keys, ACCOUNT_ROLES, log);
  file.save();
}

async function cmdDeploy(o: Opts) {
  const { file, net, keys } = loadOrCreate(o, true);
  await fundAccounts(net, keys, ["admin"], log);
  await deployStack({ net, keys, file, wasm: loadBuiltWasm(root), params: LIVE_PARAMS, series: [SERIES.US_REAL_GDP_SAAR, SERIES.US_PAYEMS_CHG], log });
}

/** The live oracle's GDP series as a SEP-40 price feed, for contracts that read prices. */
async function cmdFeed(o: Opts) {
  const { file, net, keys } = loadOrCreate(o);
  const series = SERIES.US_REAL_GDP_SAAR.id;
  const firstPeriod = Math.min(...file.data.vintages.filter((v) => v.series === series).map((v) => v.period));
  await deployFeed({ net, keys, file, wasm: loadBuiltWasm(root).feed, series, firstPeriod, log });
}

async function cmdPropose(o: Opts, pdfs: string[], figure?: ReleaseFigure) {
  const { file, net, keys } = loadOrCreate(o);
  for (const p of pdfs) {
    const pdf = new Uint8Array(readFileSync(resolve(root, p)));
    await proposeDocument({ file, net, keys, horizon: o.horizon, root, log }, pdf, { name: basename(p), figure });
  }
}

/** The PCE price index from the same documents: a second series behind the same hashes. */
async function cmdPrices(o: Opts) {
  const { file, net, keys } = loadOrCreate(o);
  await registerSeries({ net, admin: keys.keypair("admin"), file, series: [SERIES.US_PCE_PRICES_SAAR], log });
  await cmdPropose(o, LIVE_PDFS, "prices");
}

/** The four versions of June 2025's jobs figure. Attested-only: BLS posts no hash that could back them. */
async function cmdLabor(o: Opts) {
  const { file, net, keys } = loadOrCreate(o);
  const ctx: OpsContext = { file, net, keys, horizon: o.horizon, root, log };
  for (const e of loadLaborIndex(root).entries) {
    const csv = readFileSync(join(root, "fixtures/labor", e.file), "utf8");
    await proposePayems(ctx, { label: e.label, period: e.period, csv, releasedAt: e.released_at_unix, sourceUrl: e.url });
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

/** The awaited record, if it is on chain and not voided. */
async function thirdOnChain(net: Net, oracleId: string) {
  const state = await read("period", oracleClient(net, oracleId).period({ series: AWAITED.series, period: AWAITED.period }));
  return state.vintages.find((v) => v.status.tag !== "Voided" && v.input.label === AWAITED.label);
}

/** Settles each recorded market the contract lets it settle, then claims for every stake it owes. */
async function settleAll(ctx: OpsContext, waitUntil?: number) {
  for (const m of ctx.file.data.markets) await settleAndClaim(ctx, m, { waitUntil });
}

async function cmdSettle(o: Opts, waitUntil?: number) {
  const { file, net, keys } = loadOrCreate(o);
  await settleAll({ file, net, keys, horizon: o.horizon, root, log }, waitUntil);
}

/** For watch-shift.yml: exit code 0 when a watch run would have nothing to do. */
function cmdDone(o: Opts, until: string) {
  const file = DeploymentFile.load(resolve(root, o.deployment));
  const done = watchIsDone(file.data, Date.parse(until), Date.now());
  console.log(done ? "nothing is left to watch" : "still waiting");
  process.exitCode = done ? 0 : 1;
}

function capture(pdf: DownloadedPdf, posting: OfficialPosting): string {
  const dir = resolve(root, process.env.FP_CAPTURE_DIR ?? "ops/live/captured");
  mkdirSync(dir, { recursive: true });
  const name = basename(new URL(pdf.url).pathname);
  writeFileSync(join(dir, name), pdf.bytes);
  const meta = { url: pdf.url, sha256: pdf.sha256, size: pdf.bytes.length, retrieved_at: pdf.retrieved_at, http: pdf.http, posting };
  writeFileSync(join(dir, `${name}.json`), JSON.stringify(meta, null, 2) + "\n");
  return join(dir, name);
}

interface WatchOpts {
  since: string;
  from: string;
  until: string;
  deadline?: string;
  interval: string;
  settle?: boolean;
}

/**
 * SPEC §6.2 watch: poll Commerce postings every `interval` seconds from
 * `from` to `until`; for each new one, match → extract → attest → propose.
 * `deadline` ends this process earlier (one Actions job). With `settle` the
 * market is settled too, at the first moment its contract allows: on the
 * THIRD record once that is final, or at its `resolve_by` without it.
 */
async function cmdWatch(o: Opts, w: WatchOpts) {
  const { file, net, keys } = loadOrCreate(o);
  const ctx: OpsContext = { file, net, keys, horizon: o.horizon, root, log };
  const oracleId = file.require("contracts").oracle?.id;
  if (!oracleId) throw new Error("deploy first");
  const matcher = new PdfMatcher();
  const window = {
    since: w.since,
    from: Date.parse(w.from),
    until: Date.parse(w.until),
    stop: w.deadline ? Date.parse(w.deadline) : Infinity,
    intervalMs: Number(w.interval) * 1000,
  };
  log(`watch: since ${w.since}, polling from ${w.from} to ${w.until}, this run stops by ${iso(Math.min(window.until, window.stop))}`);
  await watchLoop(window, {
    record: async () => {
      const third = await thirdOnChain(net, oracleId);
      if (!third) return undefined;
      const finalAt = Number(third.finalizes_at) * 1000;
      return { summary: `THIRD is on chain: value ${third.input.value}, status ${third.status.tag}, final from ${iso(finalAt)}`, finalAt };
    },
    postings: async () => (await officialPostingsSince(o.horizon, w.since)).postings,
    match: (p) => matcher.match(p.memo_hex, expectedGdpPdfUrls(AWAITED.period, AWAITED.label, [new Date(p.posted_at), new Date()])),
    propose: async (p, pdf) => {
      log(`captured ${capture(pdf, p)}`);
      const doc = { name: basename(new URL(pdf.url).pathname), sourceUrl: pdf.url, postings: [p] };
      await proposeDocument(ctx, pdf.bytes, doc);
      if (!file.data.series?.some((s) => s.id === SERIES.US_PCE_PRICES_SAAR.id)) return;
      // The market waits for growth. Whatever is wrong with the other figure must not hold that up.
      await proposeDocument(ctx, pdf.bytes, { ...doc, figure: "prices" }).catch((e: Error) => log(`PCE prices not proposed: ${e.message}`));
    },
    settle: w.settle ? (waitUntil) => settleAll(ctx, waitUntil) : undefined,
    deadlines: () => openDeadlines(file.data),
    now: Date.now,
    sleep,
    log,
  });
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
program.command("feed").description("deploy the price feed that shows the oracle's GDP series").action(run(cmdFeed));
program.command("prices").description("register the PCE price series and propose it from the same BEA PDFs; safe to rerun").action(run(cmdPrices));
program.command("labor").description("propose the committed versions of June 2025's jobs figure, attested-only; safe to rerun").action(run(cmdLabor));
program.command("open-market").description("create the THIRD market and place the two bets").action(run(cmdOpenMarket));
program
  .command("bootstrap")
  .description("accounts, deploy, propose the posted releases, open the market; safe to rerun")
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
program
  .command("settle")
  .description("settle the recorded markets once final and claim for the winners")
  .option("--wait-until <iso>", "keep retrying NotReady until this time")
  .action(async (c: { waitUntil?: string }) => cmdSettle(program.opts<Opts>(), c.waitUntil ? Date.parse(c.waitUntil) : undefined));
program
  .command("watch")
  .description("poll Commerce postings and propose matching BEA GDP releases (SPEC §6.2)")
  .option("--since <iso>", "ignore postings before this time", WATCH.since)
  .option("--from <iso>", "start polling at", WATCH.from)
  .option("--until <iso>", "end of the watch window", WATCH.until)
  .option("--deadline <iso>", "stop this process by (one Actions job)")
  .option("--interval <seconds>", "polling interval", "60")
  .option("--settle", "settle the market and claim, once the THIRD record is final or the market's deadline passes")
  .action(async (w: WatchOpts) => cmdWatch(program.opts<Opts>(), w));
program
  .command("done")
  .description("exit 0 if a watch run would have nothing to do, 1 if something is still open")
  .option("--until <iso>", "end of the watch window", WATCH.until)
  .action((c: { until: string }) => cmdDone(program.opts<Opts>(), c.until));

program.parseAsync().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
