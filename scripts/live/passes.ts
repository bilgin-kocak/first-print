/** One pass of the two hourly jobs, weather.yml and due.yml. */
import { SERIES } from "@first-print/core";
import { openMarket, settleCovers } from "@first-print/chain";
import {
  RefusedError,
  confirmInArchive,
  dailyReports,
  disputedFigures,
  forecastHigh,
  proposeDailyHigh,
  settleAll,
} from "@first-print/watcher";
import { duePass } from "../due";
import { periodsOf } from "../live-state";
import { loadSchedule } from "../next-markets";
import { recordGrowth, recordJobs } from "../record-release";
import { CITY, dayMarkets, loadSeason, plannedHigh, weatherPass } from "../weather";
import { documents, log, open, openWeather, register, root, type Opts } from "./context";

/** One pass for .github/workflows/weather.yml: New York's daily high and the markets on it. */
export async function weather(o: Opts, path: string) {
  const ctx = openWeather(o, path);
  const { net, keys, file } = ctx;
  await register(ctx, SERIES.NYC_HIGH_TEMP_F);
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
export async function due(o: Opts, schedule: string) {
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
