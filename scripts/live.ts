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
import { DEFAULT_HORIZON, EXPLORER, SERIES, bytesToHex, sha256, type OfficialPosting } from "@first-print/core";
import {
  ACCOUNT_ROLES,
  ContractCallError,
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
  send,
  writeNetwork,
  type MarketSpec,
  type Net,
  type TxRecord,
} from "@first-print/chain";
import type { DownloadedPdf } from "@first-print/watcher";
import {
  PdfMatcher,
  expectedGdpPdfUrls,
  gdpVintage,
  officialPostingsSince,
  prepareGdp,
  proposeVintage,
  repoRoot,
} from "@first-print/watcher";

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
const txLine = (r: TxRecord) => `${r.hash}${r.explorer ? ` ${r.explorer}` : ""}`;
const show = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));

/** The watch window (PLAN §1: Commerce has posted 0.9–28.5 h after a release). */
const WATCH = { since: "2026-12-23T00:00:00Z", from: "2026-12-23T13:25:00Z", until: "2026-12-24T20:30:00Z" };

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
  const { file, net, keys } = loadOrCreate(o, true);
  file.data.accounts = await fundAccounts(net, keys, ACCOUNT_ROLES, log);
  file.save();
}

async function cmdDeploy(o: Opts) {
  const { file, net, keys } = loadOrCreate(o, true);
  await fundAccounts(net, keys, ["admin"], log);
  await deployStack({ net, keys, file, wasm: builtWasm(), params: LIVE_PARAMS, log });
}

function sourceUrlFor(docSha256: string): string | undefined {
  const index = JSON.parse(readFileSync(join(root, "fixtures/bea/index.json"), "utf8")) as {
    entries: Array<{ sha256: string; url: string }>;
  };
  return index.entries.find((e) => e.sha256 === docSha256)?.url;
}

/** Hash → posting → Horizon re-check → extraction → attest → propose, then record it. */
async function proposePdf(
  ctx: { file: DeploymentFile; net: Net; keys: Keys; horizon: string },
  pdf: Uint8Array,
  opts: { name: string; sourceUrl?: string; postings?: OfficialPosting[] },
) {
  const { file, net, keys } = ctx;
  const oracleId = file.require("contracts").oracle?.id;
  if (!oracleId) throw new Error("deploy first");
  const prep = await prepareGdp(pdf, { horizon: ctx.horizon, root, postings: opts.postings });
  const ex = prep.extraction;
  log(`${opts.name}: ${ex.label} ${ex.period} = ${ex.value} (${ex.title}); posting ${EXPLORER.pubnetTx(prep.posting.tx_hash)}`);
  const v = gdpVintage(ex, prep.docSha256, prep.posting);
  const r = await proposeVintage({
    net,
    oracleId,
    submitter: keys.keypair("admin"),
    attestorSeeds: keys.attestorSeeds(),
    series: SERIES.US_REAL_GDP_SAAR.id,
    period: ex.period,
    vintage: v,
    log,
  });
  if (r.status === "proposed") {
    file.record(r.record);
    file.data.vintages.push({
      series: SERIES.US_REAL_GDP_SAAR.id,
      period: ex.period,
      label: v.label,
      attempt: r.attempt,
      value: v.value.toString(),
      released_at: Number(v.releasedAt),
      doc_sha256: prep.docSha256,
      tier: "GovAnchored",
      commerce_tx: prep.posting.tx_hash,
      source_url: opts.sourceUrl ?? sourceUrlFor(prep.docSha256),
      propose_tx: r.record.hash,
    });
    file.save();
    log(`explorer: ${txLine(r.record)}`);
  }
  return r;
}

async function cmdPropose(o: Opts, pdfs: string[]) {
  const { file, net, keys } = loadOrCreate(o);
  for (const p of pdfs) {
    const pdf = new Uint8Array(readFileSync(resolve(root, p)));
    await proposePdf({ file, net, keys, horizon: o.horizon }, pdf, { name: basename(p) });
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

/** The live market's target: a non-voided THIRD record for Q3 2026. */
async function thirdOnChain(net: Net, oracleId: string) {
  const state = await read("period", oracleClient(net, oracleId).period({ series: THIRD_MARKET.series, period: THIRD_MARKET.period }));
  return state.vintages.find((v) => v.status.tag !== "Voided" && v.input.label === "THIRD");
}

/** Settles each recorded market once its answer is final, then claims for every winning bet. */
async function cmdSettle(o: Opts, waitUntil?: number) {
  const { file, net, keys } = loadOrCreate(o);
  const marketId = file.require("contracts").market?.id;
  if (!marketId) throw new Error("deploy first");
  markets: for (const m of file.data.markets) {
    const reader = marketClient(net, marketId);
    while (!m.settle) {
      const before = await read("market", reader.market({ id: BigInt(m.id) }));
      if (before.state.tag !== "Open") {
        m.settle = { state: show(before.state), answer: show(before.answer) };
        file.save();
        log(`market #${m.id} was already settled by another account: ${m.settle.state}`);
        break;
      }
      try {
        const { record } = await send(net, `settle market #${m.id}`, marketClient(net, marketId, keys.keypair("admin")).settle({ id: BigInt(m.id) }));
        file.record(record);
        const after = await read("market", reader.market({ id: BigInt(m.id) }));
        m.settle = { state: show(after.state), answer: show(after.answer), tx: record.hash };
        file.save();
        log(`market #${m.id} settled: ${m.settle.state}, oracle answer ${m.settle.answer}; ${txLine(record)}`);
      } catch (e) {
        if (!(e instanceof ContractCallError && e.contractError === "NotReady")) throw e;
        if (!waitUntil || Date.now() + 60_000 > waitUntil) {
          log(`market #${m.id}: the oracle answer is not final yet (NotReady)`);
          continue markets;
        }
        log(`market #${m.id}: NotReady, checking again in 60 s`);
        await sleep(60_000);
      }
    }
    const state = await read("market", reader.market({ id: BigInt(m.id) }));
    const winners = m.bets.filter((b) =>
      state.state.tag === "Void" ? true : state.state.tag === "Resolved" && state.state.values[0].tag === b.side,
    );
    for (const b of winners) {
      if (m.claims.some((c) => c.role === b.role)) continue;
      const user = keys.keypair(b.role);
      const { record, result } = await send(
        net,
        `claim market #${m.id} for ${b.role}`,
        marketClient(net, marketId, user).claim({ user: user.publicKey(), id: BigInt(m.id) }),
      );
      const amount = (result as { unwrap?: () => bigint }).unwrap?.() ?? (result as unknown as bigint);
      m.claims.push({ role: b.role, amount: amount.toString(), tx: record.hash });
      file.record(record);
      log(`${b.role} claimed ${amount} stroops from market #${m.id}; ${txLine(record)}`);
    }
  }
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
 * `from`; for each new one, match → extract → attest → propose. Stops when
 * the THIRD record is on chain (then optionally settles), at `until`, or at
 * this process's `deadline` (one Actions job).
 */
async function cmdWatch(o: Opts, w: WatchOpts) {
  const { file, net, keys } = loadOrCreate(o);
  const oracleId = file.require("contracts").oracle?.id;
  if (!oracleId) throw new Error("deploy first");
  const from = Date.parse(w.from);
  const until = Date.parse(w.until);
  const deadline = Math.min(until, w.deadline ? Date.parse(w.deadline) : Infinity);
  const intervalMs = Number(w.interval) * 1000;
  const matcher = new PdfMatcher();
  const handled = new Set<string>();
  const lastReport = new Map<string, number>();
  let beat = 0;
  log(`watch: since ${w.since}, polling from ${w.from} to ${w.until}, this run stops by ${iso(deadline)}`);

  for (;;) {
    const third = await thirdOnChain(net, oracleId).catch((e: unknown) => {
      log(`oracle read failed: ${(e as Error).message}`);
      return undefined;
    });
    if (third) {
      log(`THIRD is on chain: value ${third.input.value}, status ${third.status.tag}, final from ${iso(Number(third.finalizes_at) * 1000)}`);
      if (!w.settle) return;
      const ready = Number(third.finalizes_at) * 1000 + 15_000;
      if (ready > deadline) {
        log("the challenge window ends after this run's deadline; the next run settles");
        return;
      }
      if (ready > Date.now()) {
        log(`waiting for the challenge window to close at ${iso(ready)}`);
        await sleep(ready - Date.now());
      }
      await cmdSettle(o, deadline);
      return;
    }
    const now = Date.now();
    if (now >= deadline) {
      log(now >= until ? "watch window closed: no posting matched a GDP release" : "this run's deadline reached; the next run continues");
      return;
    }
    if (now < from) {
      const wake = Math.min(from, deadline);
      log(`waiting until ${iso(wake)}`);
      await sleep(Math.min(wake - now, 30 * 60_000));
      continue;
    }
    try {
      const { postings } = await officialPostingsSince(o.horizon, w.since);
      for (const p of postings) {
        if (handled.has(p.tx_hash)) continue;
        const guesses = expectedGdpPdfUrls(THIRD_MARKET.period, "THIRD", [new Date(p.posted_at), new Date()]);
        const m = await matcher.match(p.memo_hex, guesses);
        if (!m.matched) {
          if (Date.now() - (lastReport.get(p.tx_hash) ?? 0) > 15 * 60_000) {
            lastReport.set(p.tx_hash, Date.now());
            log(`official posting ${p.tx_hash} (${p.posted_at}) memo ${p.memo_hex}: no BEA GDP PDF matches yet`);
            for (const t of m.tried) console.log(`    ${t.url}: ${t.result}`);
          }
          continue;
        }
        handled.add(p.tx_hash);
        log(`MATCH: posting ${EXPLORER.pubnetTx(p.tx_hash)} memo ${p.memo_hex} = sha256 of ${m.pdf.url}`);
        log(`captured ${capture(m.pdf, p)}`);
        try {
          await proposePdf({ file, net, keys, horizon: o.horizon }, m.pdf.bytes, {
            name: basename(new URL(m.pdf.url).pathname),
            sourceUrl: m.pdf.url,
            postings: [p],
          });
        } catch (e) {
          log(`REFUSED or failed for ${m.pdf.url}: ${(e as Error).message}`);
        }
      }
    } catch (e) {
      log(`poll failed: ${(e as Error).message}`);
    }
    if (Date.now() - beat > 10 * 60_000) {
      beat = Date.now();
      log(`watching: ${handled.size} posting(s) handled since ${w.since}`);
    }
    await sleep(intervalMs);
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
  .option("--settle", "after the THIRD record is final, settle the market and claim")
  .action(async (w: WatchOpts) => cmdWatch(program.opts<Opts>(), w));

program.parseAsync().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
