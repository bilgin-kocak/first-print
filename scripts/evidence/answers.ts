/** Every question that Kalshi settled on US jobs and growth, against the estimates that followed. */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { isoSeconds } from "@first-print/core";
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
} from "../revised-answers";
import { writeFixture as write } from "../sources";
import { kalshiSeries } from "./kalshi";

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

/** What Kalshi paid on US jobs and growth, next to the estimates that followed. */
export async function answers(): Promise<void> {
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
