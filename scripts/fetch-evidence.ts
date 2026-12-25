/**
 * Fetch the public records that the README and the web app quote on which
 * version of a figure counts, and write them to fixtures/markets/, rules/,
 * cases/ and feeds/. `contracts` fetches the published code of the other author's market
 * that the demo settles on GDP, into fixtures/third-party/. Needs network
 * access; needs no account. Any record that doesn't read as expected is
 * refused, and its file stays as it was.
 *
 *   pnpm fetch:evidence [markets|answers|terms|rules|storm|correction|feeds|contracts|stellar|open]
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { type ThirdPartySource, rpcServer, writeNetwork } from "@first-print/chain";
import { isoSeconds } from "@first-print/core";
import { type BeaIndexFile, paths, readJson, repoRoot, writeJson } from "@first-print/watcher";
import { EVENTS, type Log, toRevisionCase } from "./ampleforth";
import {
  type FeedHistory,
  type Release,
  abiString,
  decodeRound,
  matchRounds,
  words,
} from "./feed-history";
import { toIndexCorrection } from "./index-correction";
import { loadLaborIndex } from "./labor-fixtures";
import {
  type KalshiMarket,
  type PolymarketEvent,
  toCancelledEstimate,
  toEvidence,
  toJobsReport,
  toKalshiTotals,
  toOpenQuestions,
  toPolymarketTotals,
} from "./market-evidence";
import {
  type RevisedAnswers,
  type Vintage,
  checkReleases,
  jobsAdded,
  monthOf,
  parseVintages,
  quarterOf,
  toReports,
  toSeriesAnswers,
} from "./revised-answers";
import {
  type KalshiSeries,
  type RevisionRules,
  termsByTrading,
  toKalshiRules,
  toPolymarketRules,
} from "./revision-rules";
import { KALSHI, curl, document, json, kalshi, pdfTexts, writeFixture as write } from "./sources";
import { type Repository, type StellarDemand, toStellarDemand } from "./stellar-demand";
import { toStormBond } from "./storm-bond";
import { toSwapIndices } from "./swap-indices";
import { type TreasurySources, toTreasuryRule } from "./treasury-rule";

const POLYMARKET_EVENTS = "https://gamma-api.polymarket.com/events";
const POLYMARKET = `${POLYMARKET_EVENTS}?slug=`;
/** Polymarket's events on US GDP have at least one of these tags. */
const POLYMARKET_TAGS = ["gdp", "macro-indicators"].map(
  (tag) => `${POLYMARKET_EVENTS}?tag_slug=${tag}`,
);
/**
 * The questions of our markets on the next figures (scripts/next-markets.ts), and when those close.
 */
const OPEN_QUESTIONS = {
  "KXPAYROLLS-26DEC-T75000": "2027-01-08T13:29:00Z",
  "KXGDP-27JAN28-T1.5": "2027-01-28T13:29:00Z",
};
const FISCAL_DATA = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1";
const TIPS = { code: "TIPS", issuer: "GAJ4KSYLVBJKQ4UBPKJJXPYWVIRZWVTIYRMHBXTHGCDS4XJXXYEUALVD" };
const ETHEREUM = "https://ethereum-rpc.publicnode.com";
const FEED = "0x1e9cb00c0AC8d2a171f44E63bE7532AD7224F6D1";
/**
 * Ampleforth on Ethereum mainnet: its contracts, proposal 23, and the blocks of its daily runs from
 * September 28 to October 17, 2023.
 */
const AMPLEFORTH = {
  /** Serves logs that old, which the node above doesn't. */
  source: "https://cloudflare-eth.com",
  batch: 10,
  policy: "0x1B228a749077b8e307C5856cE62Ef35d96Dca2ea",
  token: "0xD46bA6D942050d489DBd938a2C909A5d5039A161",
  governor: "0x8a994C6F55Be1fD2B4d0dc3B8f8F7D4E3a2dA8F1",
  created: 18293416,
  executed: 18340541,
  runs: [
    18231130, 18238261, 18245402, 18252561, 18259722, 18266889, 18274035, 18281189, 18288370,
    18295489, 18302647, 18309792, 18316936, 18324088, 18331219, 18338362, 18345504, 18352656,
    18359834, 18366977,
  ],
};
const ALFRED = "https://alfred.stlouisfed.org/graph/alfredgraph.csv";
/**
 * The days BLS published a jobs report, from the first month Kalshi asked about. October 2025 had
 * no report of its own.
 */
const JOBS_REPORTS = `
  2023-04-07 2023-05-05 2023-06-02 2023-07-07 2023-08-04 2023-09-01 2023-10-06 2023-11-03 2023-12-08
  2024-01-05 2024-02-02 2024-03-08 2024-04-05 2024-05-03 2024-06-07 2024-07-05 2024-08-02 2024-09-06 2024-10-04 2024-11-01 2024-12-06
  2025-01-10 2025-02-07 2025-03-07 2025-04-04 2025-05-02 2025-06-06 2025-07-03 2025-08-01 2025-09-05 2025-11-20 2025-12-16
  2026-01-09 2026-02-11 2026-03-06 2026-04-03 2026-05-08 2026-06-05 2026-07-02 2026-08-07 2026-09-04 2026-10-02 2026-11-06 2026-12-04`;
/**
 * The days BEA published an estimate of GDP, from the first quarter Kalshi asked about. The third
 * quarter of 2025 had two, not three.
 */
const GDP_ESTIMATES = `
  2021-07-29 2021-08-26 2021-09-30 2021-10-28 2021-11-24 2021-12-22
  2022-01-27 2022-02-24 2022-03-30 2022-04-28 2022-05-26 2022-06-29 2022-07-28 2022-08-25 2022-09-29 2022-10-27 2022-11-30 2022-12-22
  2023-01-26 2023-02-23 2023-03-30 2023-04-27 2023-05-25 2023-06-29 2023-07-27 2023-08-30 2023-09-28 2023-10-26 2023-11-29 2023-12-21
  2024-01-25 2024-02-28 2024-03-28 2024-04-25 2024-05-30 2024-06-27 2024-07-25 2024-08-29 2024-09-26 2024-10-30 2024-11-27 2024-12-19
  2025-01-30 2025-02-27 2025-03-27 2025-04-30 2025-05-29 2025-06-26 2025-07-30 2025-08-28 2025-09-25 2025-12-23
  2026-01-22 2026-02-20 2026-03-13 2026-04-09 2026-04-30 2026-05-28 2026-06-25 2026-07-30 2026-08-26 2026-09-30 2026-10-29 2026-11-25 2026-12-23`;
/** The release in which BEA moved its price indexes to another base year. */
const NEW_BASE_YEAR = {
  url: "https://www.bea.gov/sites/default/files/2023-09/gdp2q23_3rd.pdf",
  date: "2023-09-28",
  quote:
    "The reference year for chain-type quantity and price indexes and for the chain-dollar estimates is updated to 2017 from 2012.",
};

interface SeriesMarkets {
  url: string;
  series: string;
  markets: KalshiMarket[];
}
const seriesRead = new Map<string, SeriesMarkets>();

/** Every market of a Kalshi series. Settled ones move from /markets to /historical/markets. */
async function kalshiSeries(series: string): Promise<SeriesMarkets> {
  const read = seriesRead.get(series);
  if (read) return read;
  const markets = new Map<string, KalshiMarket>();
  for (const path of ["historical/markets", "markets"]) {
    let cursor = "";
    do {
      const page = await kalshi<{ markets: KalshiMarket[]; cursor?: string }>(
        `${path}?series_ticker=${series}&limit=1000${cursor && `&cursor=${encodeURIComponent(cursor)}`}`,
      );
      for (const m of page.markets) markets.set(m.ticker, m);
      cursor = page.markets.length ? (page.cursor ?? "") : "";
    } while (cursor);
  }
  const found = {
    url: `${KALSHI}/historical/markets?series_ticker=${series}`,
    series,
    markets: [...markets.values()],
  };
  seriesRead.set(series, found);
  return found;
}

/**
 * A series as ALFRED kept it on each of `days`. It takes twelve days per request and answers
 * slowly, so three requests run at once.
 */
async function alfred(
  id: string,
  from: string,
  days: string,
  period: (day: string) => string,
): Promise<{ url: string; vintages: Vintage[] }> {
  const dates = days.trim().split(/\s+/);
  const batches = Array.from({ length: Math.ceil(dates.length / 12) }, (_, i) =>
    dates.slice(i * 12, i * 12 + 12),
  );
  const read = async (batch: string[]) => {
    const all = (x: string) => batch.map(() => x).join();
    const args = [
      "-sS",
      "--fail",
      "--max-time",
      "60",
      "--retry",
      "3",
      `${ALFRED}?id=${all(id)}&cosd=${all(from)}&vintage_date=${batch.join()}`,
    ];
    return parseVintages((await promisify(execFile)("curl", args)).stdout, id, batch, period);
  };
  const vintages: Vintage[] = [];
  for (let i = 0; i < batches.length; i += 3)
    vintages.push(...(await Promise.all(batches.slice(i, i + 3).map(read))).flat());
  return { url: `${ALFRED}?id=${id}&cosd=${from}&vintage_date=`, vintages };
}

/** Every Polymarket event with one of the tags, closed or open. */
function polymarketTagged(): PolymarketEvent[] {
  const events: PolymarketEvent[] = [];
  for (const url of POLYMARKET_TAGS.flatMap((tag) => [
    `${tag}&closed=true`,
    `${tag}&closed=false`,
  ])) {
    for (
      let page: PolymarketEvent[] = [], offset = 0;
      offset === 0 || page.length === 100;
      offset += 100
    ) {
      page = json<PolymarketEvent[]>(`${url}&limit=100&offset=${offset}&order=id&ascending=true`);
      events.push(...page);
    }
  }
  return events;
}

const releases: Release[] = readJson<BeaIndexFile>(paths().beaIndex).entries.flatMap(
  ({ file, extraction: x }) =>
    x.ok
      ? [
          {
            file,
            period: x.period,
            label: x.label,
            figure: (Number(x.value) / 10).toFixed(1),
            released_at: x.released_at,
          },
        ]
      : [],
);

async function markets(): Promise<void> {
  const marketUrl = (ticker: string) => `${KALSHI}/historical/markets/${ticker}`;
  const q3 = {
    kalshi: marketUrl("KXGDP-26OCT30-T4.0"),
    polymarket: `${POLYMARKET}us-gdp-growth-in-q3-2026-20260730144539767`,
  };
  const settled = toEvidence(
    {
      url: q3.kalshi,
      body: (await kalshi<{ market: KalshiMarket }>("historical/markets/KXGDP-26OCT30-T4.0"))
        .market,
    },
    { url: q3.polymarket, body: json<PolymarketEvent[]>(q3.polymarket)[0] },
    isoSeconds(),
  );
  const gdp = await kalshiSeries("KXGDP");
  const event = "KXGDP-25OCT30";
  const polymarket = `${POLYMARKET}us-gdp-growth-in-q3-2025`;
  const cancelled = toCancelledEstimate(
    {
      url: `${KALSHI}/events/${event}`,
      marketUrl,
      markets: gdp.markets.filter((m) => m.event_ticker === event),
    },
    { url: polymarket, body: json<PolymarketEvent[]>(polymarket)[0] },
    releases.filter((r) => r.period === 20253),
    isoSeconds(),
  );
  const payrolls = await kalshiSeries("KXPAYROLLS");
  const june = "KXPAYROLLS-25JUN";
  const jobs = toJobsReport(
    {
      url: `${KALSHI}/events/${june}`,
      marketUrl,
      markets: payrolls.markets.filter((m) => m.event_ticker === june),
    },
    loadLaborIndex(repoRoot()).entries.map(({ label, extraction: x }) => ({
      label,
      value: x.ok ? x.value : "not extracted",
    })),
    isoSeconds(),
  );
  const revisions = [
    await kalshiSeries("KXJOBREVISION"),
    await kalshiSeries("KXJOBREVISIONS"),
    await kalshiSeries("KXPAYROLLSREV"),
  ];
  const totals = toKalshiTotals({ gdp, payrolls, revisions }, isoSeconds());
  const onChain = toPolymarketTotals(
    { urls: POLYMARKET_TAGS, events: polymarketTagged() },
    isoSeconds(),
  );
  write("markets/gdp-q3-2026.json", settled);
  write("markets/gdp-q3-2025.json", cancelled);
  write("markets/jobs-june-2025.json", jobs);
  write("markets/kalshi-totals.json", totals);
  write("markets/polymarket-totals.json", onChain);
  console.log(
    `Kalshi ${settled.kalshi.ticker}: ${settled.kalshi.result} at ${settled.kalshi.expiration_value}`,
  );
  console.log(
    `Kalshi ${cancelled.kalshi.event}: ${cancelled.kalshi.markets} markets settled at ${cancelled.kalshi.settled_on}, ${cancelled.kalshi.settled_at}`,
  );
  console.log(
    `Kalshi ${jobs.event}: ${jobs.markets} markets settled at ${jobs.settled_on}, ${jobs.settled_at}`,
  );
  for (const s of [totals.gdp, totals.payrolls])
    console.log(`Kalshi ${s.series}: ${s.markets} markets, ${s.volume_contracts} contracts`);
  console.log(
    `Polymarket: ${onChain.us_gdp.events} events on the advance estimate of US GDP, $${onChain.us_gdp.volume_usd}`,
  );
}

/**
 * Kalshi's markets on the questions that ours ask about the next figures. They can be read until
 * they close.
 */
async function open(): Promise<void> {
  const found = [];
  for (const [ticker, closesAt] of Object.entries(OPEN_QUESTIONS)) {
    const { market } = await kalshi<{ market: KalshiMarket }>(`markets/${ticker}`);
    found.push({ url: `${KALSHI}/markets/${ticker}`, body: market, closesAt });
  }
  const file = toOpenQuestions(found, isoSeconds());
  write("markets/kalshi-open-questions.json", file);
  for (const q of file.questions)
    console.log(`Kalshi ${q.ticker}: open until ${q.closes_at}, ${q.volume_contracts} contracts`);
}

/** What Kalshi paid on US jobs and growth, next to the estimates that followed. */
async function answers(): Promise<void> {
  const [levels, growth, payrolls, gdp] = await Promise.all([
    alfred("PAYEMS", "2023-02-01", JOBS_REPORTS, monthOf),
    alfred("A191RL1Q225SBEA", "2021-04-01", GDP_ESTIMATES, quarterOf),
    kalshiSeries("KXPAYROLLS"),
    kalshiSeries("KXGDP"),
  ]);
  checkReleases(levels.vintages, 1, "2025-10");
  checkReleases(growth.vintages, 3, "2025-Q3");
  const file: RevisedAnswers = {
    retrieved_at: isoSeconds(),
    jobs: toSeriesAnswers(
      { questions_url: payrolls.url, figures_url: levels.url },
      toReports(payrolls.markets, levels.vintages.map(jobsAdded)),
    ),
    growth: toSeriesAnswers(
      { questions_url: gdp.url, figures_url: growth.url },
      toReports(gdp.markets, growth.vintages),
    ),
  };
  write("markets/revised-answers.json", file);
  for (const [name, { followed, changed }] of Object.entries({
    jobs: file.jobs,
    growth: file.growth,
  })) {
    console.log(
      `Kalshi on ${name}: ${changed.questions} of ${followed.questions} answers changed within two estimates, in ${changed.reports} of ${followed.reports} reports`,
    );
  }
}

/**
 * What the terms on two prediction markets say about a result that is corrected later: Kalshi's 200
 * most traded, and Polymarket's 600 largest events of a year.
 */
async function terms(): Promise<void> {
  const at = isoSeconds();
  const list = "series?include_volume=true";
  const { series } = await kalshi<{ series: KalshiSeries[] }>(list);
  const texts = await pdfTexts(
    termsByTrading(series)
      .slice(0, 200)
      .map((t) => t.url),
  );
  const from = `${Number(at.slice(0, 4)) - 1}${at.slice(4, 10)}`;
  const largest = `${POLYMARKET_EVENTS}?closed=true&order=volume&ascending=false&end_date_min=${from}`;
  const events = [0, 100, 200, 300, 400, 500].flatMap((offset) =>
    json<PolymarketEvent[]>(`${largest}&limit=100&offset=${offset}`),
  );
  const found: RevisionRules = {
    retrieved_at: at,
    kalshi: toKalshiRules({ url: `${KALSHI}/${list}`, series }, texts),
    polymarket: toPolymarketRules({ url: largest, from, events }),
  };
  write("markets/revision-rules.json", found);
  const { leave_out, read, contracts } = found.kalshi;
  const share = ((100 * leave_out.contracts) / contracts).toFixed(1);
  console.log(
    `Kalshi: ${leave_out.terms} of the ${leave_out.terms + read.without.length} terms read leave out later revisions. They cover ${share}% of all trading.`,
  );
  for (const r of found.polymarket.rules)
    console.log(`Polymarket: ${r.events} events with $${r.volume_usd} count ${r.counts}`);
}

async function rules(): Promise<void> {
  const cfr =
    "https://www.govinfo.gov/content/pkg/CFR-2025-title31-vol2/xml/CFR-2025-title31-vol2-part356-appB.xml";
  const notice =
    "https://www.treasurydirect.gov/instit/annceresult/press/preanre/2025/SPL_20251126_1.pdf";
  const used = `${FISCAL_DATA}/accounting/od/tips_cpi_data_detail?fields=index_date,ref_cpi&filter=index_date:eq:2026-01-01&page%5Bsize%5D=1`;
  const outstanding = `${FISCAL_DATA}/debt/mspd/mspd_table_1?fields=record_date,security_class_desc,total_mil_amt&sort=-record_date&page%5Bsize%5D=20`;
  const asset = `https://horizon.stellar.org/assets?asset_code=${TIPS.code}&asset_issuer=${TIPS.issuer}`;
  const swaps = {
    list: "https://www.fpml.org/coding-scheme/inflation-index-description",
    note: "https://www.isda.org/a/RARgE/CPI-U_Fixing_Market_Practice_Notice_25-11-2025.pdf",
  };
  const { records } = json<{ _embedded: { records: TreasurySources["asset"]["records"] } }>(
    asset,
  )._embedded;
  const rule = toTreasuryRule(
    {
      regulation: { url: cfr, xml: curl(cfr).toString("utf8") },
      notice: await document(notice),
      used: { url: used, rows: json<{ data: TreasurySources["used"]["rows"] }>(used).data },
      outstanding: {
        url: outstanding,
        rows: json<{ data: TreasurySources["outstanding"]["rows"] }>(outstanding).data,
      },
      asset: { url: asset, records, toml: curl(records[0]!._links.toml.href).toString("utf8") },
    },
    isoSeconds(),
  );
  const indices = toSwapIndices(
    {
      list: { url: swaps.list, xml: curl(swaps.list).toString("utf8") },
      note: await document(swaps.note),
    },
    isoSeconds(),
  );
  write("rules/us-tips.json", rule);
  write("rules/inflation-swaps.json", indices);
  console.log(
    `US Treasury: index number ${rule.notice.index_number} on ${rule.notice.date}, ${rule.outstanding.usd_millions} million USD outstanding`,
  );
  console.log(
    `FpML: ${indices.list.name_a_version} of ${indices.list.indices} inflation indices name a version, ${indices.both.length} exist under both names`,
  );
}

/** A bond that paid by a hurricane's pressure, a figure given twice. */
async function storm(): Promise<void> {
  const artemis = (path: string) => {
    const url = `https://www.artemis.bm/news/${path}/`;
    return { url, html: curl(url).toString("utf8") };
  };
  const bond = toStormBond(
    {
      after: artemis("multicat-mexico-cat-bond-faces-hurricane-patricia-loss-but-how-much"),
      outcome: artemis("multicat-mexico-2012-class-c-cat-bond-notes-officially-a-50-loss"),
      market: artemis("annual-catastrophe-bond-issuance-record-broken-at-25-9bn"),
      report: await document("https://www.nhc.noaa.gov/data/tcr/EP202015_Patricia.pdf"),
      worldBank: await document(
        "https://documents1.worldbank.org/curated/en/799241548872273775/insuring-the-philippines-against-natural-disasters-case-study.pdf",
      ),
    },
    isoSeconds(),
  );
  write("cases/mexico-storm-bond-2015.json", bond);
  console.log(`${bond.bond}: ${bond.usd_millions_paid} of ${bond.usd_millions} million USD paid`);
}

/**
 * The error the US found in its consumer price index in 2000: its bonds kept to the first figures,
 * its pensions were made up.
 */
async function correction(): Promise<void> {
  const page = (url: string) => ({ url, html: curl(url).toString("utf8") });
  const found = toIndexCorrection(
    {
      statement: page("https://treasurydirect.gov/news/2000/release-09-28"),
      law: page("https://www.govinfo.gov/content/pkg/PLAW-106publ554/html/PLAW-106publ554.htm"),
      // Report 94-803 of the Congressional Research Service, from an archive of its reports.
      report: page(
        "https://www.everycrsreport.com/files/2025-01-15_94-803_815e11bcbf9cbed6dd566260223f0cac6ff8120c.html",
      ),
      bulletin: await document(
        "https://trumpwhitehouse.archives.gov/sites/whitehouse.gov/files/omb/bulletins/2001-2008/b01-04.pdf",
      ),
    },
    isoSeconds(),
  );
  write("cases/us-cpi-error-2000.json", found);
  const { increase } = found.pensions;
  console.log(
    `${found.index.name} ${found.index.month}: ${found.index.published}, corrected ${found.index.correct}; pensions ${increase.paid}, corrected ${increase.corrected}`,
  );
}

type Request = { method: string; params: unknown[] };
/**
 * JSON-RPC calls, in batches as small as the node wants them. A call without a result stops the
 * script.
 */
function rpc<T>(url: string, requests: readonly Request[], size = requests.length): T[] {
  if (requests.length > size)
    return [
      ...rpc<T>(url, requests.slice(0, size), size),
      ...rpc<T>(url, requests.slice(size), size),
    ];
  const replies = json<Array<{ id: number; result?: T; error?: unknown }>>(
    url,
    requests.map((r, id) => ({ jsonrpc: "2.0", id, ...r })),
  );
  if (!Array.isArray(replies))
    throw new Error(`${url} refused the batch: ${JSON.stringify(replies)}`);
  return requests.map((r, id) => {
    const reply = replies.find((x) => x.id === id);
    if (reply?.result === undefined || reply.result === null)
      throw new Error(`${r.method}: ${JSON.stringify(reply?.error)}`);
    return reply.result;
  });
}

async function feeds(): Promise<void> {
  chainlink();
  await ampleforth();
}

/** How BEA's new base year reached a live contract, from that contract's own event logs. */
async function ampleforth(): Promise<void> {
  const { url, date, quote } = NEW_BASE_YEAR;
  const { sha256, text } = await document(url);
  if (!text.replace(/\s+/g, " ").includes(quote)) throw new Error(`${url} doesn't say “${quote}”`);
  const { source, batch, policy, token, governor, created, executed, runs } = AMPLEFORTH;
  const hex = (n: number) => `0x${n.toString(16)}`;
  const at = (block: number, address: string[], topics: string[]): Request => ({
    method: "eth_getLogs",
    params: [{ address, topics: [topics], fromBlock: hex(block), toBlock: hex(block) }],
  });
  const [made, done, ...daily] = rpc<Log[]>(
    source,
    [
      at(created, [governor], [EVENTS.created]),
      at(executed, [governor], [EVENTS.executed]),
      ...runs.map((b) => at(b, [policy, token], [EVENTS.run, EVENTS.corrected, EVENTS.supply])),
    ],
    batch,
  );
  if (made?.length !== 1 || done?.length !== 1)
    throw new Error("the proposal's logs aren't in the blocks they were in");
  const numbers = [created, executed, ...runs].map(hex);
  const blocks = rpc<{ timestamp: string }>(
    source,
    numbers.map((n) => ({ method: "eth_getBlockByNumber", params: [n, false] })),
    batch,
  );
  const times = new Map(
    numbers.map((n, i) => [n, isoSeconds(Number(blocks[i]!.timestamp) * 1000)]),
  );
  const timeOf = (block: string) => times.get(hex(Number(block))) ?? "";
  const on = { source, policy, token, governor, bea: { url, sha256, date, quote } };
  const found = toRevisionCase(
    on,
    { created: made[0]!, executed: done[0]!, runs: daily.flat() },
    timeOf,
    isoSeconds(),
  );
  write("feeds/ampleforth-bea-revision.json", found);
  console.log(
    `Ampleforth: ${found.wrong.runs} runs aimed at $${found.wrong.target} instead of $${found.wrong.corrected}, ${found.needless.runs} of them added ${found.needless.ampl} AMPL`,
  );
}

function chainlink(): void {
  const call = (data: string) => ({ method: "eth_call", params: [{ to: FEED, data }, "latest"] });
  const ask = (requests: Request[]) => rpc<string>(ETHEREUM, requests);
  // description(), decimals(), latestRoundData()
  const [chain, block, description, decimals, latest] = ask([
    { method: "eth_chainId", params: [] },
    { method: "eth_blockNumber", params: [] },
    call("0x7284e416"),
    call("0x313ce567"),
    call("0xfeaf968c"),
  ]) as [string, string, string, string, string];
  if (Number(chain) !== 1 || words(decimals)[0] !== 1n)
    throw new Error("this isn't the one-decimal feed on Ethereum mainnet");
  // getRoundData(uint80)
  const rounds = ask(
    Array.from({ length: decodeRound(latest).round }, (_, i) =>
      call(`0x9a6fc8f5${((1n << 64n) | BigInt(i + 1)).toString(16).padStart(64, "0")}`),
    ),
  ).map(decodeRound);
  const history: FeedHistory = {
    retrieved_at: isoSeconds(),
    source: ETHEREUM,
    proxy: FEED,
    description: abiString(description),
    read_at_block: Number(block),
    rounds: matchRounds(rounds, releases),
  };
  write("feeds/chainlink-us-gdp.json", history);
  console.log(
    `${history.description}: ${history.rounds.length} rounds, ${history.rounds.filter((r) => r.change === "revision").length} of them revisions`,
  );
}

/**
 * Stellar Hedge's two contracts as its author published them on testnet. The demo and the Rust
 * tests pin their hashes.
 */
async function contracts(): Promise<void> {
  const dir = join(repoRoot(), "fixtures/third-party/stellar-hedge");
  const source = readJson<ThirdPartySource>(join(dir, "source.json"));
  const rpc = rpcServer(writeNetwork({ WRITE_NETWORK: "testnet" }));
  const fetched = await Promise.all(
    source.contracts.map(async (c) => ({
      ...c,
      code: await rpc.getContractWasmByContractId(c.testnet_id),
    })),
  );
  for (const { file, code, sha256 } of fetched) {
    const got = createHash("sha256").update(code).digest("hex");
    if (got !== sha256)
      throw new Error(`the code published at ${file} is now ${got}, not ${sha256}`);
  }
  const license = curl(
    `${source.repo.replace("https://github.com/", "https://raw.githubusercontent.com/")}/${source.commit}/LICENSE`,
  );
  if (!license.includes("MIT License")) throw new Error("its licence isn't MIT any more");
  for (const { file, code } of fetched) writeFileSync(join(dir, file), code);
  writeFileSync(join(dir, "LICENSE"), license);
  writeJson(join(dir, "source.json"), { ...source, retrieved_at: isoSeconds() });
  console.log(
    `${source.project}: ${fetched.map((c) => `${c.file} ${c.code.length} bytes`).join(", ")}`,
  );
}

/** All that GitHub's search finds for these words, a hundred repositories to a page. */
function repositories(words: string): { url: string; items: Repository[] } {
  const q = encodeURIComponent(words).replaceAll("%20", "+");
  const items: Repository[] = [];
  for (let page = 1; ; page++) {
    const found = json<{ total_count: number; incomplete_results: boolean; items: Repository[] }>(
      `https://api.github.com/search/repositories?q=${q}&per_page=100&page=${page}`,
    );
    if (found.incomplete_results) throw new Error(`GitHub's search for "${words}" broke off`);
    items.push(...found.items);
    if (items.length >= found.total_count || !found.items.length) break;
  }
  return { url: `https://github.com/search?q=${q}&type=repositories`, items };
}

/**
 * Who could use official figures on Stellar: the uses its foundation quoted, the government debt
 * that has tokens there, the prediction markets people publish for it, and what Chainlink's feeds
 * give them.
 */
async function stellar(): Promise<void> {
  const file = "markets/stellar-demand.json";
  const blog = (path: string) => {
    const url = `https://stellar.org/blog/${path}`;
    return { url, html: curl(url).toString("utf8") };
  };
  const searches = ["stellar prediction market", "soroban prediction market"].map(repositories);
  const demand = toStellarDemand(
    {
      post: blog("foundation-news/department-of-commerce-posts-gdp-data-on-stellar"),
      report: await document(
        "https://blockworks.com/api/investor-report/stellar-token-holder-report-q3-2026/pdf",
      ),
      searches,
      guide: blog(
        "developers/ways-to-read-chainlink-prices-on-stellar-data-feeds-and-data-streams",
      ),
      launch: blog(
        "foundation-news/chainlink-is-now-live-on-stellar-unleashing-a-new-wave-of-defi-innovation",
      ),
    },
    isoSeconds(),
  );
  const known = readJson<Partial<StellarDemand>>(join(repoRoot(), "fixtures", file)).builders;
  const added = demand.builders.repositories.filter((r) => !known?.repositories.includes(r));
  write(file, demand);
  if (added.length) console.log(`  new on GitHub, so read what they are: ${added.join(", ")}`);
  console.log(
    `${demand.builders.accounts} accounts publish a prediction market for Stellar, ${demand.builders.active.accounts} of them active since ${demand.builders.active.since}; Chainlink has ${demand.feeds.listed.length} feeds there`,
  );
  console.log(
    `${demand.debt.quarter}: tokens on Stellar for ${demand.debt.us.usd_millions} million USD of US Treasury debt and ${demand.debt.other.usd_millions} million USD of other government debt`,
  );
}

/**
 * `open` comes last: once its markets have closed it refuses, and by then the others are written.
 */
const all = { markets, answers, terms, rules, storm, correction, feeds, contracts, stellar, open };
const asked = process.argv.slice(2);
for (const name of asked.length ? asked : Object.keys(all)) {
  if (!(name in all))
    throw new Error(`unknown evidence "${name}": use ${Object.keys(all).join(", ")}`);
  await all[name as keyof typeof all]();
}
