/**
 * What .github/workflows/due.yml does in one hourly pass (PLAN C33): puts the
 * scheduled figures that are out on the oracle, then settles the markets that
 * can be settled.
 */
import type { Deployment, MarketRecord } from "@first-print/chain";
import type { OfficialPosting } from "@first-print/core";
import { extractReleaseFromPdf } from "@first-print/core/extract";
import { triedLines, type DownloadedPdf, type LiveMatch } from "@first-print/watcher";
import { isRecorded, marketClosed } from "./live-state";
import type { Release } from "./next-markets";

/**
 * Figures that are out by `now`, that an open market waits for, and that the oracle doesn't hold
 * yet. Oldest first: it takes them in order.
 */
export function dueReleases(d: Deployment, releases: readonly Release[], now: number): Release[] {
  return releases
    .filter((r) => Date.parse(r.released_at) <= now)
    .filter((r) => !isRecorded(d, r))
    .filter((r) =>
      d.markets.some((m) => m.series === r.series && m.period === r.period && !marketClosed(m)),
    )
    .sort((a, b) => a.released_at.localeCompare(b.released_at));
}

const DAY = 86_400_000;

export interface DueSteps {
  /**
   * Extracts, attests and proposes. Throws when the figure isn't there yet or doesn't check out.
   */
  record(r: Release): Promise<void>;
  settle(markets: readonly MarketRecord[]): Promise<void>;
  log(msg: string): void;
}

/** GitHub starts scheduled runs late now and then, so one hour a day could go by without a pass. */
const ALARM_HOURS = [14, 15];

/**
 * A figure that can't be recorded is left for the next pass. Once it has been
 * out for two days, a daily pass or two fail over it, because GitHub writes to
 * the repository's owner about a failed run.
 */
export async function duePass(
  d: Deployment,
  releases: readonly Release[],
  now: number,
  s: DueSteps,
): Promise<void> {
  const due = dueReleases(d, releases, now);
  if (!due.length) s.log("no scheduled figure is waiting to be recorded");
  for (const r of due) {
    s.log(`due since ${r.released_at}: ${r.series} ${r.period} ${r.label}`);
    await s.record(r).catch((e: Error) => s.log(`not recorded: ${e.message}`));
  }
  await s.settle(d.markets.filter((m) => !marketClosed(m) && m.betting_closes_at * 1000 <= now));
  const late = dueReleases(d, releases, now - 2 * DAY).map(
    (r) => `${r.series} ${r.period} ${r.label}`,
  );
  if (late.length && ALARM_HOURS.includes(new Date(now).getUTCHours()))
    throw new Error(`still missing two days after its release: ${late.join(", ")}`);
}

/**
 * The posting and the file of a GDP release. Commerce may also have posted the hash of another one
 * since, which isn't this job's.
 */
export async function matchRelease(
  r: Release,
  postings: readonly OfficialPosting[],
  match: (p: OfficialPosting) => Promise<LiveMatch>,
  log: (msg: string) => void,
): Promise<{ posting: OfficialPosting; pdf: DownloadedPdf }> {
  if (!postings.length) throw new Error("Commerce has posted no hash since the release");
  for (const posting of postings) {
    const m = await match(posting);
    if (!m.matched) {
      log(
        `posting ${posting.tx_hash} memo ${posting.memo_hex}: no file of BEA's has this hash${triedLines(m.tried)}`,
      );
      continue;
    }
    const { growth } = await extractReleaseFromPdf(m.pdf.bytes);
    if (growth.ok && growth.extraction.period === r.period && growth.extraction.label === r.label)
      return { posting, pdf: m.pdf };
    log(
      `posting ${posting.tx_hash} is of ${m.pdf.url}: ${growth.ok ? `${growth.extraction.period} ${growth.extraction.label}` : growth.reason}`,
    );
  }
  throw new Error("no hash posted since the release leads to this figure");
}
