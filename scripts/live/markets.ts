/** The markets, bets and cover on the live oracle's figures. */
import { resolve } from "node:path";
import { SERIES, unixSeconds } from "@first-print/core";
import {
  DeploymentFile,
  fundAccounts,
  ledgerTime,
  marketClient,
  openAid,
  openCover,
  openMarket,
  oracleClient,
  payAid,
  read,
  type MarketSpec,
} from "@first-print/chain";
import { settleAll } from "@first-print/watcher";
import { AWAITED, marketClosed, missingFigures, periodsOf } from "../live-state";
import { loadSchedule, nextMarkets } from "../next-markets";
import { NOVEMBER_JOBS, novemberJobsCover } from "../november-jobs-cover";
import { parisBet } from "../paris-bets";
import { loadParisIndex } from "../paris-fixtures";
import { recordJobs } from "../record-release";
import { documents, log, open, openWeather, root, type Opts } from "./context";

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

export async function openThird(o: Opts) {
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
export async function next(o: Opts, schedule: string) {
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

/** Puts November 2026's jobs figure on the oracle and offers cover on it until it is revised. */
export async function coverNext(o: Opts, schedule: string) {
  const ctx = open(o);
  if (missingFigures(ctx.file.data, NOVEMBER_JOBS).length)
    await recordJobs(ctx, NOVEMBER_JOBS, documents(o));
  const spec = novemberJobsCover("bettor-no", loadSchedule(root, schedule));
  await openCover({ ...ctx, spec });
}

/**
 * A bet on each of these two days, settled on both of its numbers. It asks the witness for them,
 * and they have to be final by then, so one call decides both parts.
 */
export async function parisBets(o: Opts, path: string) {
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

export async function settle(o: Opts, waitUntil?: number) {
  const ctx = open(o);
  await settleAll(ctx, ctx.file.data.markets, waitUntil);
}

export async function status(o: Opts) {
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
