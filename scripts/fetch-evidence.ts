/**
 * Fetch the public records that the README and the web app quote on which
 * version of a figure counts, and write them to fixtures/markets/, rules/ and
 * feeds/. `contracts` fetches the published code of the other author's market
 * that the demo settles on GDP, into fixtures/third-party/. Needs network
 * access; needs no account. Any record that doesn't read as expected is
 * refused, and its file stays as it was.
 *
 *   pnpm fetch:evidence [markets|rules|feeds|contracts]
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { type ThirdPartySource, rpcServer, writeNetwork } from "@first-print/chain";
import { pdfToPages } from "@first-print/core/extract";
import { type BeaIndexFile, paths, readJson, repoRoot, writeJson } from "@first-print/watcher";
import { type FeedHistory, type Release, abiString, decodeRound, matchRounds, words } from "./feed-history";
import { loadLaborIndex } from "./labor-fixtures";
import { type KalshiMarket, type PolymarketEvent, toCancelledEstimate, toEvidence, toJobsReport, toKalshiTotals } from "./market-evidence";
import { toSwapIndices } from "./swap-indices";
import { type TreasurySources, toTreasuryRule } from "./treasury-rule";

const KALSHI = "https://api.elections.kalshi.com/trade-api/v2";
const POLYMARKET = "https://gamma-api.polymarket.com/events?slug=";
const FISCAL_DATA = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1";
const TIPS = { code: "TIPS", issuer: "GAJ4KSYLVBJKQ4UBPKJJXPYWVIRZWVTIYRMHBXTHGCDS4XJXXYEUALVD" };
const ETHEREUM = "https://ethereum-rpc.publicnode.com";
const FEED = "0x1e9cb00c0AC8d2a171f44E63bE7532AD7224F6D1";

function curl(url: string, body?: unknown): Buffer {
  const post = body === undefined ? [] : ["-H", "content-type: application/json", "--data-binary", "@-"];
  return execFileSync("curl", ["-sS", "--fail", "--max-time", "60", "--retry", "3", ...post, url], {
    input: body === undefined ? undefined : JSON.stringify(body),
    maxBuffer: 1 << 26,
  });
}
const json = <T>(url: string, body?: unknown) => JSON.parse(curl(url, body).toString("utf8")) as T;
const now = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");

function write(path: string, value: object): void {
  const file = join(repoRoot(), "fixtures", path);
  mkdirSync(dirname(file), { recursive: true });
  writeJson(file, value);
}

/** Kalshi's public API counts requests per address. When the budget is spent it says so, and a few seconds later it answers. */
async function kalshi<T>(path: string): Promise<T> {
  for (let left = 10; ; left--) {
    const reply = execFileSync("curl", ["-sS", "--max-time", "60", "-w", "\n%{http_code}", `${KALSHI}/${path}`], { encoding: "utf8", maxBuffer: 1 << 26 });
    const status = reply.slice(-3);
    if (status === "200") return JSON.parse(reply.slice(0, -4)) as T;
    if (status !== "429" || left === 0) throw new Error(`Kalshi answered ${status} for ${path}`);
    await sleep(6000);
  }
}

/** Every market of a Kalshi series. Settled ones move from /markets to /historical/markets. */
async function kalshiSeries(series: string): Promise<{ url: string; series: string; markets: KalshiMarket[] }> {
  const markets = new Map<string, KalshiMarket>();
  for (const path of ["historical/markets", "markets"]) {
    let cursor = "";
    do {
      const page = await kalshi<{ markets: KalshiMarket[]; cursor?: string }>(`${path}?series_ticker=${series}&limit=1000${cursor && `&cursor=${encodeURIComponent(cursor)}`}`);
      for (const m of page.markets) markets.set(m.ticker, m);
      cursor = page.markets.length ? (page.cursor ?? "") : "";
    } while (cursor);
  }
  return { url: `${KALSHI}/historical/markets?series_ticker=${series}`, series, markets: [...markets.values()] };
}

const releases: Release[] = readJson<BeaIndexFile>(paths().beaIndex).entries.flatMap(({ file, extraction: x }) =>
  x.ok ? [{ file, period: x.period, label: x.label, figure: (Number(x.value) / 10).toFixed(1), released_at: x.released_at }] : [],
);

async function markets(): Promise<void> {
  const marketUrl = (ticker: string) => `${KALSHI}/historical/markets/${ticker}`;
  const q3 = { kalshi: marketUrl("KXGDP-26OCT30-T4.0"), polymarket: `${POLYMARKET}us-gdp-growth-in-q3-2026-20260730144539767` };
  const settled = toEvidence(
    { url: q3.kalshi, body: (await kalshi<{ market: KalshiMarket }>("historical/markets/KXGDP-26OCT30-T4.0")).market },
    { url: q3.polymarket, body: json<PolymarketEvent[]>(q3.polymarket)[0] },
    now(),
  );
  const gdp = await kalshiSeries("KXGDP");
  const event = "KXGDP-25OCT30";
  const polymarket = `${POLYMARKET}us-gdp-growth-in-q3-2025`;
  const cancelled = toCancelledEstimate(
    { url: `${KALSHI}/events/${event}`, marketUrl, markets: gdp.markets.filter((m) => m.event_ticker === event) },
    { url: polymarket, body: json<PolymarketEvent[]>(polymarket)[0] },
    releases.filter((r) => r.period === 20253),
    now(),
  );
  const payrolls = await kalshiSeries("KXPAYROLLS");
  const june = "KXPAYROLLS-25JUN";
  const jobs = toJobsReport(
    { url: `${KALSHI}/events/${june}`, marketUrl, markets: payrolls.markets.filter((m) => m.event_ticker === june) },
    loadLaborIndex(repoRoot()).entries.map(({ label, extraction: x }) => ({ label, value: x.ok ? x.value : "not extracted" })),
    now(),
  );
  const revisions = [await kalshiSeries("KXJOBREVISION"), await kalshiSeries("KXJOBREVISIONS"), await kalshiSeries("KXPAYROLLSREV")];
  const totals = toKalshiTotals({ gdp, payrolls, revisions }, now());
  write("markets/gdp-q3-2026.json", settled);
  write("markets/gdp-q3-2025.json", cancelled);
  write("markets/jobs-june-2025.json", jobs);
  write("markets/kalshi-totals.json", totals);
  console.log(`Kalshi ${settled.kalshi.ticker}: ${settled.kalshi.result} at ${settled.kalshi.expiration_value}`);
  console.log(`Kalshi ${cancelled.kalshi.event}: ${cancelled.kalshi.markets} markets settled at ${cancelled.kalshi.settled_on}, ${cancelled.kalshi.settled_at}`);
  console.log(`Kalshi ${jobs.event}: ${jobs.markets} markets settled at ${jobs.settled_on}, ${jobs.settled_at}`);
  for (const s of [totals.gdp, totals.payrolls]) console.log(`Kalshi ${s.series}: ${s.markets} markets, ${s.volume_contracts} contracts`);
}

async function rules(): Promise<void> {
  const cfr = "https://www.govinfo.gov/content/pkg/CFR-2025-title31-vol2/xml/CFR-2025-title31-vol2-part356-appB.xml";
  const notice = "https://www.treasurydirect.gov/instit/annceresult/press/preanre/2025/SPL_20251126_1.pdf";
  const used = `${FISCAL_DATA}/accounting/od/tips_cpi_data_detail?fields=index_date,ref_cpi&filter=index_date:eq:2026-01-01&page%5Bsize%5D=1`;
  const outstanding = `${FISCAL_DATA}/debt/mspd/mspd_table_1?fields=record_date,security_class_desc,total_mil_amt&sort=-record_date&page%5Bsize%5D=20`;
  const asset = `https://horizon.stellar.org/assets?asset_code=${TIPS.code}&asset_issuer=${TIPS.issuer}`;
  const swaps = {
    list: "https://www.fpml.org/coding-scheme/inflation-index-description",
    note: "https://www.isda.org/a/RARgE/CPI-U_Fixing_Market_Practice_Notice_25-11-2025.pdf",
  };
  const document = async (url: string) => {
    const pdf = curl(url);
    return { url, sha256: createHash("sha256").update(pdf).digest("hex"), text: (await pdfToPages(new Uint8Array(pdf))).join(" ") };
  };
  const { records } = json<{ _embedded: { records: TreasurySources["asset"]["records"] } }>(asset)._embedded;
  const rule = toTreasuryRule(
    {
      regulation: { url: cfr, xml: curl(cfr).toString("utf8") },
      notice: await document(notice),
      used: { url: used, rows: json<{ data: TreasurySources["used"]["rows"] }>(used).data },
      outstanding: { url: outstanding, rows: json<{ data: TreasurySources["outstanding"]["rows"] }>(outstanding).data },
      asset: { url: asset, records, toml: curl(records[0]!._links.toml.href).toString("utf8") },
    },
    now(),
  );
  const indices = toSwapIndices({ list: { url: swaps.list, xml: curl(swaps.list).toString("utf8") }, note: await document(swaps.note) }, now());
  write("rules/us-tips.json", rule);
  write("rules/inflation-swaps.json", indices);
  console.log(`US Treasury: index number ${rule.notice.index_number} on ${rule.notice.date}, ${rule.outstanding.usd_millions} million USD outstanding`);
  console.log(`FpML: ${indices.list.name_a_version} of ${indices.list.indices} inflation indices name a version, ${indices.both.length} exist under both names`);
}

function feeds(): void {
  const call = (data: string) => ({ method: "eth_call", params: [{ to: FEED, data }, "latest"] });
  const ask = (requests: Array<{ method: string; params: unknown[] }>): string[] => {
    const replies = json<Array<{ id: number; result?: string; error?: unknown }>>(ETHEREUM, requests.map((r, id) => ({ jsonrpc: "2.0", id, ...r })));
    return requests.map((r, id) => {
      const reply = replies.find((x) => x.id === id);
      if (reply?.result === undefined) throw new Error(`${r.method}: ${JSON.stringify(reply?.error)}`);
      return reply.result;
    });
  };
  // description(), decimals(), latestRoundData()
  const [chain, block, description, decimals, latest] = ask([
    { method: "eth_chainId", params: [] },
    { method: "eth_blockNumber", params: [] },
    call("0x7284e416"),
    call("0x313ce567"),
    call("0xfeaf968c"),
  ]) as [string, string, string, string, string];
  if (Number(chain) !== 1 || words(decimals)[0] !== 1n) throw new Error("this isn't the one-decimal feed on Ethereum mainnet");
  // getRoundData(uint80)
  const rounds = ask(
    Array.from({ length: decodeRound(latest).round }, (_, i) => call(`0x9a6fc8f5${((1n << 64n) | BigInt(i + 1)).toString(16).padStart(64, "0")}`)),
  ).map(decodeRound);
  const history: FeedHistory = {
    retrieved_at: now(),
    source: ETHEREUM,
    proxy: FEED,
    description: abiString(description),
    read_at_block: Number(block),
    rounds: matchRounds(rounds, releases),
  };
  write("feeds/chainlink-us-gdp.json", history);
  console.log(`${history.description}: ${history.rounds.length} rounds, ${history.rounds.filter((r) => r.change === "revision").length} of them revisions`);
}

/** Stellar Hedge's two contracts as its author published them on testnet. The demo and the Rust tests pin their hashes. */
async function contracts(): Promise<void> {
  const dir = join(repoRoot(), "fixtures/third-party/stellar-hedge");
  const source = readJson<ThirdPartySource>(join(dir, "source.json"));
  const rpc = rpcServer(writeNetwork({ WRITE_NETWORK: "testnet" }));
  const fetched = await Promise.all(source.contracts.map(async (c) => ({ ...c, code: await rpc.getContractWasmByContractId(c.testnet_id) })));
  for (const { file, code, sha256 } of fetched) {
    const got = createHash("sha256").update(code).digest("hex");
    if (got !== sha256) throw new Error(`the code published at ${file} is now ${got}, not ${sha256}`);
  }
  const license = curl(`${source.repo.replace("https://github.com/", "https://raw.githubusercontent.com/")}/${source.commit}/LICENSE`);
  if (!license.includes("MIT License")) throw new Error("its licence isn't MIT any more");
  for (const { file, code } of fetched) writeFileSync(join(dir, file), code);
  writeFileSync(join(dir, "LICENSE"), license);
  writeJson(join(dir, "source.json"), { ...source, retrieved_at: now() });
  console.log(`${source.project}: ${fetched.map((c) => `${c.file} ${c.code.length} bytes`).join(", ")}`);
}

const all = { markets, rules, feeds, contracts };
const asked = process.argv.slice(2);
for (const name of asked.length ? asked : Object.keys(all)) {
  if (!(name in all)) throw new Error(`unknown evidence "${name}": use ${Object.keys(all).join(", ")}`);
  await all[name as keyof typeof all]();
}
