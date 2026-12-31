/** The watch for Commerce's next posting (watch.yml, SPEC §6.2). */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isoSeconds } from "@first-print/core";
import { DeploymentFile, oracleClient, read } from "@first-print/chain";
import {
  PdfMatcher,
  expectedGdpPdfUrls,
  postingsReader,
  settleAll,
  watchLoop,
  type OpsContext,
} from "@first-print/watcher";
import { AWAITED, missingFigures, openDeadlines, watchIsDone, watchedMarkets } from "../live-state";
import { captureRelease } from "../record-release";
import { CAPTURED, log, open, root, type Opts } from "./context";

/**
 * The watch window. Commerce has posted 0.5–28.5 h after a release (SPEC §3.3), but US federal
 * offices closed on Dec 24, 2026 and reopen on Monday, Dec 28 (PLAN C23).
 */
export const WATCH = JSON.parse(readFileSync(join(root, "ops/live/watch.json"), "utf8")) as Record<
  "since" | "from" | "until",
  string
>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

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

/** For watch-shift.yml: exit code 0 when a watch run would have nothing to do. */
export function done(o: Opts, until: string) {
  const file = DeploymentFile.load(resolve(root, o.deployment));
  const nothingLeft = watchIsDone(file.data, Date.parse(until), Date.now());
  console.log(nothingLeft ? "nothing is left to watch" : "still waiting");
  process.exitCode = nothingLeft ? 0 : 1;
}

export interface WatchOpts {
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
export async function watch(o: Opts, w: WatchOpts) {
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
