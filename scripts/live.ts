/**
 * pnpm live <command>: deploys and runs the live testnet stack (ops/README.md).
 * In GitHub Actions the keys come from the FP_MASTER_SEED secret; for a local
 * rehearsal pass --allow-file-keys with FP_KEYS_DIR, FP_DEPLOYMENT and
 * FP_CAPTURE_DIR set to scratch locations. Every id and hash this writes comes
 * from a submitted transaction.
 */
import { readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { Command } from "commander";
import { DEFAULT_HORIZON, SERIES, STATIONS, isoSeconds, unixSeconds } from "@first-print/core";
import {
  ACCOUNT_ROLES,
  ContractCallError,
  DeploymentFile,
  Keys,
  LIVE_PARAMS,
  buyCover,
  deployAid,
  deployCover,
  deployFeed,
  deployStack,
  feedClient,
  fundAccounts,
  ledgerTime,
  loadBuiltWasm,
  marketClient,
  nativeSac,
  openAid,
  openCover,
  openMarket,
  oracleClient,
  payAid,
  read,
  registerSeries,
  send,
  settleCover,
  settleCovers,
  writeNetwork,
  type MarketSpec,
  type VersionKey,
} from "@first-print/chain";
import type { ReleaseFigure } from "@first-print/core/extract";
import {
  PdfMatcher,
  RefusedError,
  disputedFigures,
  expectedGdpPdfUrls,
  postingsReader,
  confirmInArchive,
  dailyReports,
  forecastHigh,
  proposeDailyHigh,
  proposeParisHigh,
  proposeDocument,
  proposeLandfall,
  proposePayems,
  repoRoot,
  ruleOnChallenge,
  settleAll,
  skipVersion,
  watchLoop,
  type OpsContext,
} from "@first-print/watcher";
import { download } from "./download";
import { duePass } from "./due";
import { COVERED, juneJobsCover } from "./june-jobs-cover";
import { NOVEMBER_JOBS, novemberJobsCover } from "./november-jobs-cover";
import { loadLaborIndex } from "./labor-fixtures";
import {
  AWAITED,
  figuresToSkip,
  marketClosed,
  missingFigures,
  openDeadlines,
  periodsOf,
  watchIsDone,
  watchedMarkets,
} from "./live-state";
import { SCHEDULE_PATH, loadSchedule, nextMarkets } from "./next-markets";
import { captureRelease, recordGrowth, recordJobs, type Documents } from "./record-release";
import { WEATHER_PATH } from "./docs/format";
import { AID_ROLES, stormAid } from "./storm-aid";
import { loadStormIndex } from "./storm-fixtures";
import { trace } from "./trace";
import { loadWeatherIndex, readWeather } from "./weather-fixtures";
import { parisBet } from "./paris-bets";
import { loadParisIndex } from "./paris-fixtures";
import { CITY, dayMarkets, loadSeason, plannedHigh, weatherFile, weatherPass } from "./weather";

const root = repoRoot();
const XLM = 10_000_000n;

/** The live market (SPEC §8, M2). The second estimate said 4.3%. Does the third hold it? */
const THIRD_MARKET: MarketSpec = {
  name: "us-gdp-2026q3-third-gte-4.3",
  question: "Will BEA's third estimate of Q3 2026 real GDP growth be ≥ 4.3%?",
  series: AWAITED.series,
  period: AWAITED.period,
  policy: { tag: "Label", values: [AWAITED.label] },
  cmp: "Gte",
  threshold: 43n,
  scale: SERIES.US_REAL_GDP_SAAR.scale,
  bettingClosesAt: BigInt(unixSeconds("2026-12-23T13:29:00Z")),
  resolveBy: BigInt(unixSeconds("2026-12-28T12:00:00Z")),
  bets: [
    { role: "bettor-yes", side: "Yes", amount: 120n * XLM },
    { role: "bettor-no", side: "No", amount: 80n * XLM },
  ],
};

/**
 * The GDP releases from Q4 2025 on that Commerce has posted a hash for. Two
 * earlier quarters are left out: Q2 2025's advance estimate is older than the
 * postings, and the oracle takes estimates in order. Q3 2025's estimates have
 * other names, INITIAL and UPDATED, which this series doesn't have.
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

/**
 * The watch window. Commerce has posted 0.5–28.5 h after a release (SPEC §3.3), but US federal
 * offices closed on Dec 24, 2026 and reopen on Monday, Dec 28 (PLAN C23).
 */
const WATCH = JSON.parse(readFileSync(join(root, "ops/live/watch.json"), "utf8")) as Record<
  "since" | "from" | "until",
  string
>;

/**
 * What every command works with. Refuses a deployment file that belongs to another network or to
 * other keys.
 */
function open(o: Opts, create = false): OpsContext & { root: string } {
  const net = writeNetwork();
  const keys = Keys.fromEnv({ requireMaster: !o.allowFileKeys, root });
  const path = resolve(root, o.deployment);
  const rest = { net, keys, horizon: o.horizon, root, log };
  if (DeploymentFile.exists(path)) {
    const file = DeploymentFile.load(path);
    if (file.data.network_passphrase !== net.passphrase)
      throw new Error(`${path} belongs to another network`);
    if (file.data.key_source !== keys.source)
      throw new Error(`${path} used ${file.data.key_source} keys, this run has ${keys.source}`);
    if (file.data.accounts.admin !== keys.publicKey("admin"))
      throw new Error(`${path} has another admin; wrong key source`);
    return { ...rest, file };
  }
  if (!create) throw new Error(`${path} does not exist; run accounts or deploy first`);
  const accounts = Object.fromEntries(ACCOUNT_ROLES.map((r) => [r, keys.publicKey(r)]));
  const file = DeploymentFile.create(path, {
    kind: o.allowFileKeys ? "rehearsal" : "live",
    network: net.name,
    network_passphrase: net.passphrase,
    rpc_url: net.rpcUrl,
    key_source: keys.source,
    accounts,
    native_sac: nativeSac(net),
  });
  log(`created ${path}`);
  return { ...rest, file };
}

async function cmdAccounts(o: Opts) {
  const { file, net, keys } = open(o, true);
  file.data.accounts = await fundAccounts(net, keys, ACCOUNT_ROLES, log);
  file.save();
}

async function cmdDeploy(o: Opts) {
  const ctx = open(o, true);
  await fundAccounts(ctx.net, ctx.keys, ["admin"], log);
  await deployStack({
    ...ctx,
    wasm: loadBuiltWasm(root),
    params: LIVE_PARAMS,
    series: [SERIES.US_REAL_GDP_SAAR, SERIES.US_PAYEMS_CHG],
  });
}

/**
 * The live oracle's GDP series as a SEP-40 price feed, for contracts that read
 * prices. Its readers only simulate calls, which doesn't renew its storage, and
 * testnet archives a new contract after a week. The call sent here keeps the
 * feed for four months. Run the command again before they are over.
 */
async function cmdFeed(o: Opts) {
  const ctx = open(o);
  const { file, net, keys } = ctx;
  const series = SERIES.US_REAL_GDP_SAAR.id;
  const firstPeriod = Math.min(
    ...file.data.vintages.filter((v) => v.series === series).map((v) => v.period),
  );
  const feed = await deployFeed({ ...ctx, wasm: loadBuiltWasm(root).feed, series, firstPeriod });
  const { record } = await send(
    net,
    "renew feed",
    feedClient(net, feed.id, keys.keypair("admin")).config(),
  );
  file.record(record);
  log(`feed ${feed.id}: renewed in ${record.hash}`);
}

/** Deploys the cover contract and plays one offer to its end, which also keeps both from expiring. */
async function cmdCover(o: Opts) {
  const ctx = open(o);
  await deployCover({ ...ctx, wasm: loadBuiltWasm(root).cover });
  const until = BigInt((await ledgerTime(ctx.net)) + 3_600);
  const cover = await openCover({ ...ctx, spec: juneJobsCover("bettor-no", until) });
  await buyCover({ ...ctx, cover, role: "bettor-yes", amount: COVERED }).catch((e: unknown) => {
    // An earlier run stopped before anybody bought. The writer gets its money back all the same.
    if (!(e instanceof ContractCallError && e.contractError === "SalesClosed")) throw e;
    ctx.log(`cover ${cover.name}: nobody bought before sales closed`);
  });
  await settleCover({ ...ctx, cover });
}

/** Where the documents that a run attests are kept. */
const CAPTURED = resolve(root, process.env.FP_CAPTURE_DIR ?? "ops/live/captured");

/** Where the official documents come from, for figures that the repository doesn't have yet. */
function documents(o: Opts): Documents {
  const matcher = new PdfMatcher();
  return {
    postings: (since) => postingsReader(o.horizon, since, log)(),
    match: (memo, extraUrls) => matcher.match(memo, extraUrls),
    download,
    captured: CAPTURED,
  };
}

/** Puts November 2026's jobs figure on the oracle and offers cover on it until it is revised. */
async function cmdCoverNext(o: Opts, schedule: string) {
  const ctx = open(o);
  if (missingFigures(ctx.file.data, NOVEMBER_JOBS).length)
    await recordJobs(ctx, NOVEMBER_JOBS, documents(o));
  const spec = novemberJobsCover("bettor-no", loadSchedule(root, schedule));
  await openCover({ ...ctx, spec });
}

async function cmdPropose(o: Opts, pdfs: string[], figure?: ReleaseFigure) {
  const ctx = open(o);
  for (const p of pdfs)
    await proposeDocument(ctx, new Uint8Array(readFileSync(resolve(root, p))), {
      name: basename(p),
      figure,
    });
}

/** The PCE price index from the same documents: a second series behind the same hashes. */
async function cmdPrices(o: Opts) {
  const ctx = open(o);
  await registerSeries({
    ...ctx,
    admin: ctx.keys.keypair("admin"),
    series: [SERIES.US_PCE_PRICES_SAAR],
  });
  await cmdPropose(o, LIVE_PDFS, "prices");
}

/**
 * The four versions of June 2025's jobs figure. Attested-only: BLS posts no hash that could back
 * them.
 */
async function cmdLabor(o: Opts) {
  const ctx = open(o);
  for (const e of loadLaborIndex(root).entries) {
    const csv = readFileSync(join(root, "fixtures/labor", e.file), "utf8");
    await proposePayems(ctx, {
      label: e.label,
      period: e.period,
      csv,
      releasedAt: e.released_at_unix,
      sourceUrl: e.url,
    });
  }
}

/**
 * The pressure of two hurricanes at landfall, as given in the first bulletin and in the final
 * report. Attested-only: NHC posts no hash either.
 */
async function cmdStorm(o: Opts) {
  const ctx = open(o);
  await registerSeries({
    ...ctx,
    admin: ctx.keys.keypair("admin"),
    series: [SERIES.NHC_LANDFALL_MB],
  });
  for (const e of loadStormIndex(root).entries)
    await proposeLandfall(ctx, readFileSync(join(root, "fixtures/storms", e.file)), e.url);
}

/**
 * Deploys the aid contract, and pays aid for each of these storms. Both figures have to be final by
 * then, so one call decides both parts.
 */
async function cmdAid(o: Opts) {
  const ctx = open(o);
  await deployAid({ ...ctx, wasm: loadBuiltWasm(root).aid });
  await fundAccounts(ctx.net, ctx.keys, AID_ROLES, log);
  const fallbackAt = BigInt((await ledgerTime(ctx.net)) + 3_600);
  const storms = new Map(loadStormIndex(root).entries.map((e) => [e.period, e]));
  for (const storm of storms.values())
    await payAid({ ...ctx, aid: await openAid({ ...ctx, spec: stormAid(storm, fallbackAt) }) });
}

async function cmdOpenMarket(o: Opts) {
  const ctx = open(o);
  await fundAccounts(
    ctx.net,
    ctx.keys,
    THIRD_MARKET.bets.map((b) => b.role),
    log,
  );
  await openMarket({ ...ctx, spec: THIRD_MARKET });
}

/** The markets on the next official figures (PLAN C33), with our equal starting stakes. */
async function cmdNext(o: Opts, schedule: string) {
  const ctx = open(o);
  const specs = nextMarkets(loadSchedule(root, schedule));
  await fundAccounts(
    ctx.net,
    ctx.keys,
    [...new Set(specs.flatMap((s) => s.bets.map((b) => b.role)))],
    log,
  );
  for (const spec of specs) await openMarket({ ...ctx, spec });
}

/** The file that has the records of `series`. */
const openFor = (o: Opts, series: string): OpsContext =>
  Object.values(STATIONS).some((s) => s.series === series) ? openWeather(o, WEATHER_PATH) : open(o);

async function cmdSkip(o: Opts, release: VersionKey) {
  const ctx = openFor(o, release.series);
  for (const figure of figuresToSkip(ctx.file.data, release)) await skipVersion(ctx, figure);
}

async function cmdRule(o: Opts, figure: VersionKey, ruling: string) {
  if (ruling !== "keep" && ruling !== "void")
    throw new Error(`rule "keep" or "void", not ${JSON.stringify(ruling)}`);
  await ruleOnChallenge(openFor(o, figure.series), figure, ruling === "keep");
}

async function cmdStatus(o: Opts) {
  const path = resolve(root, o.deployment);
  if (!DeploymentFile.exists(path)) {
    console.log(`${path}: no deployment yet`);
    return;
  }
  const { file, net } = open(o);
  const c = file.require("contracts");
  console.log(
    JSON.stringify({ oracle: c.oracle?.id, market: c.market?.id, network: net.name }, null, 2),
  );
  if (!c.oracle) return;
  const oracle = oracleClient(net, c.oracle.id);
  for (const p of periodsOf(file.data.markets.filter((m) => !marketClosed(m)))) {
    const { skipped, vintages } = await read("period", oracle.period(p));
    console.log(`  ${p.series} ${p.period}: ${vintages.length} recorded`);
    for (const label of skipped) console.log(`    ${label} skipped`);
    for (const v of vintages)
      console.log(
        `    ${v.input.label} attempt ${v.attempt}: value ${v.input.value} status ${v.status.tag} finalizes_at ${v.finalizes_at}`,
      );
  }
  if (!c.market) return;
  const market = marketClient(net, c.market.id);
  for (const m of file.data.markets) {
    const s = await read("market", market.market({ id: BigInt(m.id) }));
    console.log(`  market #${m.id} ${m.name}: ${s.state.tag}, yes ${s.yes_pool} no ${s.no_pool}`);
  }
}

/** The awaited record, if it is on chain and not voided. */
async function thirdOnChain({ net, file }: OpsContext) {
  const state = await read(
    "period",
    oracleClient(net, file.contract("oracle").id).period({
      series: AWAITED.series,
      period: AWAITED.period,
    }),
  );
  return state.vintages.find((v) => v.status.tag !== "Voided" && v.input.label === AWAITED.label);
}

async function cmdSettle(o: Opts, waitUntil?: number) {
  const ctx = open(o);
  await settleAll(ctx, ctx.file.data.markets, waitUntil);
}

/** For watch-shift.yml: exit code 0 when a watch run would have nothing to do. */
function cmdDone(o: Opts, until: string) {
  const file = DeploymentFile.load(resolve(root, o.deployment));
  const done = watchIsDone(file.data, Date.parse(until), Date.now());
  console.log(done ? "nothing is left to watch" : "still waiting");
  process.exitCode = done ? 0 : 1;
}

/** The live contracts, with the weather's own deployment file. */
function openWeather(o: Opts, path: string): OpsContext {
  const live = open(o);
  return { ...live, file: weatherFile(resolve(root, path), live.file) };
}

/**
 * The three official highs of July 4, 2026 in Houston: that evening's, the next morning's and the
 * corrected one. Attested-only: the weather service posts no hash either.
 */
async function cmdHouston(o: Opts, path: string) {
  const ctx = openWeather(o, path);
  await registerSeries({
    ...ctx,
    admin: ctx.keys.keypair("admin"),
    series: [SERIES.HOU_HIGH_TEMP_F],
  });
  for (const e of loadWeatherIndex(root).entries.filter((x) => x.station === "HOU")) {
    const x = readWeather(readFileSync(join(root, "fixtures/weather", e.file), "utf8"), e);
    if (!x.ok) throw new RefusedError(`${e.file}: ${x.reason}`);
    const report = { ...x, url: e.url, docSha256: e.doc_sha256 };
    await proposeDailyHigh(ctx, SERIES.HOU_HIGH_TEMP_F.id, report);
  }
}

/**
 * Paris's highest temperature on April 6 and April 15, 2026: from the airport's reports, which bets
 * paid on, and from the climate record. Attested-only as well.
 */
async function cmdParis(o: Opts, path: string) {
  const ctx = openWeather(o, path);
  await registerSeries({
    ...ctx,
    admin: ctx.keys.keypair("admin"),
    series: [SERIES.PAR_HIGH_TEMP_C],
  });
  for (const { file, url, ...which } of loadParisIndex(root).entries)
    await proposeParisHigh(ctx, which, readFileSync(join(root, "fixtures/paris", file)), url);
}

/**
 * A bet on each of these two days, settled on both of its numbers. It asks the witness for them,
 * and they have to be final by then, so one call decides both parts.
 */
async function cmdParisBets(o: Opts, path: string) {
  const { aid, witness } = open(o).file.require("contracts");
  if (!aid || !witness) throw new Error("the live deployment has no aid contract or no witness");
  const ctx = openWeather(o, path);
  // The contract that pays the storm aid holds these bets too.
  ctx.file.require("contracts").aid = aid;
  const fallbackAt = BigInt((await ledgerTime(ctx.net)) + 3_600);
  const days = new Set(loadParisIndex(root).entries.map((e) => e.period));
  for (const day of days)
    await payAid({
      ...ctx,
      aid: await openAid({ ...ctx, spec: parisBet(day, witness.id, fallbackAt) }),
    });
}

/** One pass for .github/workflows/weather.yml: New York's daily high and the markets on it. */
async function cmdWeather(o: Opts, path: string) {
  const ctx = openWeather(o, path);
  const { net, keys, file } = ctx;
  await registerSeries({ ...ctx, admin: keys.keypair("admin"), series: [SERIES.NYC_HIGH_TEMP_F] });
  await weatherPass(file.data, loadSeason(root), Date.now(), {
    record: async (period, labels) => {
      const found = await dailyReports(CITY, period, log);
      for (const label of labels) {
        const report = found.find((r) => r.label === label);
        if (!report) throw new RefusedError(`there is no ${label} report that can be read (yet)`);
        await confirmInArchive(report);
        await proposeDailyHigh(ctx, CITY.series, report);
      }
    },
    settle: (markets) => settleAll(ctx, markets),
    open: async (period) => {
      const forecast = await plannedHigh(file, period, () => forecastHigh(CITY, period));
      for (const spec of dayMarkets(period, forecast))
        await openMarket({ net, keys, file, spec, log });
    },
    disputed: (periods) => disputedFigures(ctx, periodsOf(periods)),
    log,
  });
}

/** One pass for .github/workflows/due.yml. */
async function cmdDue(o: Opts, schedule: string) {
  const ctx = open(o);
  const docs = documents(o);
  await duePass(ctx.file.data, loadSchedule(root, schedule), Date.now(), {
    record: (r) => (r.series === SERIES.US_PAYEMS_CHG.id ? recordJobs : recordGrowth)(ctx, r, docs),
    settle: (markets) => settleAll(ctx, markets),
    settleCovers: (covers) => settleCovers(ctx, covers),
    disputed: (periods) => disputedFigures(ctx, periodsOf(periods)),
    log,
  });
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
  const ctx = open(o);
  const { data } = ctx.file;
  const matcher = new PdfMatcher();
  const window = {
    since: w.since,
    from: Date.parse(w.from),
    until: Date.parse(w.until),
    stop: w.deadline ? Date.parse(w.deadline) : Infinity,
    intervalMs: Number(w.interval) * 1000,
  };
  log(
    `watch: since ${w.since}, polling from ${w.from} to ${w.until}, this run stops by ${isoSeconds(Math.min(window.until, window.stop))}`,
  );
  await watchLoop(window, {
    record: async () => {
      const third = await thirdOnChain(ctx);
      if (!third) return undefined;
      const finalAt = Number(third.finalizes_at) * 1000;
      const summary = `THIRD is on chain: value ${third.input.value}, status ${third.status.tag}, final from ${isoSeconds(finalAt)}`;
      return { summary, finalAt, saved: missingFigures(data, AWAITED).length === 0 };
    },
    postings: postingsReader(o.horizon, w.since, log),
    match: (p) =>
      matcher.match(
        p.memo_hex,
        expectedGdpPdfUrls(AWAITED.period, AWAITED.label, [new Date(p.posted_at), new Date()]),
      ),
    propose: (p, pdf) => captureRelease(ctx, p, pdf, CAPTURED),
    settle: w.settle
      ? (waitUntil) => settleAll(ctx, watchedMarkets(data, window.until), waitUntil)
      : undefined,
    deadlines: () => openDeadlines(data, window.until),
    now: Date.now,
    sleep,
    log,
  });
}

const program = new Command("live")
  .description("Deploy and operate the live First Print stack on testnet")
  .option(
    "--deployment <path>",
    "deployment file",
    process.env.FP_DEPLOYMENT ?? "deployments/testnet-live.json",
  )
  .option("--allow-file-keys", "use FP_KEYS_DIR keys instead of FP_MASTER_SEED (rehearsals only)")
  .option(
    "--horizon <url>",
    "mainnet Horizon, for checking Commerce postings",
    process.env.HORIZON_PUBNET_URL ?? DEFAULT_HORIZON.pubnet,
  );

const run = (fn: (o: Opts) => Promise<void>) => async () => fn(program.opts<Opts>());

program
  .command("accounts")
  .description("create and fund the role accounts")
  .action(run(cmdAccounts));
program
  .command("deploy")
  .description("upload wasm, deploy oracle and market, register series")
  .action(run(cmdDeploy));
program
  .command("propose")
  .description("hash, match, verify on mainnet, extract, attest and propose BEA PDFs")
  .argument("[pdfs...]", "PDF paths", LIVE_PDFS)
  .action(async (pdfs: string[]) => cmdPropose(program.opts<Opts>(), pdfs));
program
  .command("feed")
  .description("deploy the price feed that shows the oracle's GDP series")
  .action(run(cmdFeed));
program
  .command("cover")
  .description(
    "deploy the revision cover contract, then sell and settle one offer on June 2025's jobs figure; safe to rerun",
  )
  .action(run(cmdCover));
program
  .command("prices")
  .description("register the PCE price series and propose it from the same BEA PDFs; safe to rerun")
  .action(run(cmdPrices));
program
  .command("labor")
  .description(
    "propose the committed versions of June 2025's jobs figure, attested-only; safe to rerun",
  )
  .action(run(cmdLabor));
program
  .command("storm")
  .description(
    "register the hurricane series and propose the committed versions, attested-only; safe to rerun",
  )
  .action(run(cmdStorm));
program
  .command("aid")
  .description(
    "deploy the aid contract, then open and pay storm aid on the hurricanes' figures; safe to rerun",
  )
  .action(run(cmdAid));
program
  .command("open-market")
  .description("create the THIRD market and place the two bets")
  .action(run(cmdOpenMarket));
const scheduled =
  (fn: (o: Opts, schedule: string) => Promise<void>) => async (c: { schedule: string }) =>
    fn(program.opts<Opts>(), c.schedule);
program
  .command("next")
  .description(
    "open the markets on the next official figures, with equal starting stakes; safe to rerun",
  )
  .option("--schedule <path>", "release times of the figures", SCHEDULE_PATH)
  .action(scheduled(cmdNext));
program
  .command("cover-next")
  .description(
    "record November 2026's jobs figure and offer cover on it until it is revised; safe to rerun",
  )
  .option("--schedule <path>", "release times of the figures", SCHEDULE_PATH)
  .action(scheduled(cmdCoverNext));
program
  .command("due")
  .description(
    "record the scheduled figures that are out, then settle what can be settled; one pass, safe to rerun",
  )
  .option("--schedule <path>", "release times of the figures", SCHEDULE_PATH)
  .action(scheduled(cmdDue));
const onWeather =
  (fn: (o: Opts, path: string) => Promise<void>) => async (c: { weatherDeployment: string }) =>
    fn(program.opts<Opts>(), c.weatherDeployment);
program
  .command("houston")
  .description(
    "register Houston's daily high and propose the committed versions of July 4, 2026, attested-only; safe to rerun",
  )
  .option("--weather-deployment <path>", "deployment file of the weather", WEATHER_PATH)
  .action(onWeather(cmdHouston));
program
  .command("paris")
  .description(
    "register Paris's daily high and propose both numbers for April 6 and April 15, 2026, attested-only; safe to rerun",
  )
  .option("--weather-deployment <path>", "deployment file of the weather", WEATHER_PATH)
  .action(onWeather(cmdParis));
program
  .command("paris-bets")
  .description("open a bet on each of those days and settle it on both numbers; safe to rerun")
  .option("--weather-deployment <path>", "deployment file of the weather", WEATHER_PATH)
  .action(onWeather(cmdParisBets));
program
  .command("weather")
  .description(
    "record New York's daily highs, settle the markets on them and open the next ones; one pass, safe to rerun",
  )
  .option("--weather-deployment <path>", "deployment file of the weather", WEATHER_PATH)
  .action(onWeather(cmdWeather));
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
program
  .command("skip")
  .description(
    "tell the oracle that a release will never come, for example US_REAL_GDP_SAAR 20264 ADV; safe to rerun",
  )
  .argument("<series>")
  .argument("<period>")
  .argument("<label>")
  .action(async (series: string, period: string, label: string) =>
    cmdSkip(program.opts<Opts>(), { series, period: Number(period), label }),
  );
program
  .command("rule")
  .description(
    "rule on a challenged figure, for example US_REAL_GDP_SAAR 20264 ADV keep; safe to rerun",
  )
  .argument("<series>")
  .argument("<period>")
  .argument("<label>")
  .argument("<ruling>", "keep: the figure is final; void: it is thrown out")
  .action(async (series: string, period: string, label: string, ruling: string) =>
    cmdRule(program.opts<Opts>(), { series, period: Number(period), label }, ruling),
  );
program
  .command("status")
  .description("read contracts, markets, and the versions that open markets wait for")
  .action(run(cmdStatus));
program
  .command("settle")
  .description("settle the recorded markets once final and claim for the winners")
  .option("--wait-until <iso>", "keep retrying NotReady until this time")
  .action(async (c: { waitUntil?: string }) =>
    cmdSettle(program.opts<Opts>(), c.waitUntil ? Date.parse(c.waitUntil) : undefined),
  );
program
  .command("watch")
  .description("poll Commerce postings and propose matching BEA GDP releases (SPEC §6.2)")
  .option("--since <iso>", "ignore postings before this time", WATCH.since)
  .option("--from <iso>", "start polling at", WATCH.from)
  .option("--until <iso>", "end of the watch window", WATCH.until)
  .option("--deadline <iso>", "stop this process by (one Actions job)")
  .option("--interval <seconds>", "polling interval", "60")
  .option(
    "--settle",
    "settle the market and claim, once the THIRD record is final or the market's deadline passes",
  )
  .action(async (w: WatchOpts) => cmdWatch(program.opts<Opts>(), w));
program
  .command("done")
  .description("exit 0 if a watch run would have nothing to do, 1 if something is still open")
  .option("--until <iso>", "end of the watch window", WATCH.until)
  .action((c: { until: string }) => cmdDone(program.opts<Opts>(), c.until));

program.parseAsync().catch((e: unknown) => {
  console.error(trace(e));
  process.exit(1);
});
