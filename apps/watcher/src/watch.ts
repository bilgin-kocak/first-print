/**
 * The loop behind `watch` (SPEC §6.2): poll the official postings until the
 * awaited record is on chain, the window closes, or this run's time is up.
 * What waits for the record is settled at the first moment its contract
 * allows: once the record is final, or at the contract's own deadline.
 * Everything that touches a network or the clock is passed in, so tests can
 * drive it.
 */
import { EXPLORER, isoSeconds, type OfficialPosting } from "@first-print/core";
import { triedLines, type DownloadedPdf } from "./bea";
import type { LiveMatch } from "./poll";

const MINUTE = 60_000;
/**
 * How long a failed proposal or settlement waits for its next try. The next run may be hours away.
 */
export const RETRY_MS = 10 * MINUTE;
const HEARTBEAT_MS = 10 * MINUTE;
const UNMATCHED_REPORT_MS = 15 * MINUTE;
/** Lets the ledger's clock pass a deadline or the end of the challenge window before settling. */
const SETTLE_MARGIN_MS = 15_000;
/** How long settling at a deadline may keep asking before the watch goes on. */
const DEADLINE_WAIT_MS = 2 * MINUTE;

/** `from`, `until` and `stop` are epoch milliseconds. */
export interface WatchWindow {
  /** Postings before this are not looked at. */
  since: string;
  from: number;
  until: number;
  /** When this run must end, for example an Actions job's time limit. */
  stop: number;
  intervalMs: number;
}

export interface WatchSteps {
  /**
   * The awaited record, once it is on chain. `saved` once our own file has all of that release.
   * Throws when the oracle can't be read.
   */
  record(): Promise<{ summary: string; finalAt: number; saved: boolean } | undefined>;
  /** Official postings since the window's `since`, oldest first. */
  postings(): Promise<OfficialPosting[]>;
  match(p: OfficialPosting): Promise<LiveMatch>;
  /**
   * Extracts, attests, proposes and saves. Throws when it refuses or a call fails. Safe to repeat.
   */
  propose(p: OfficialPosting, pdf: DownloadedPdf): Promise<void>;
  /**
   * Settles what can be settled, asking again until `waitUntil`. Without it the watch only records.
   */
  settle?: ((waitUntil?: number) => Promise<void>) | undefined;
  /**
   * Deadlines of the contracts still waiting for the record, in epoch milliseconds. After it a
   * contract settles without the record.
   */
  deadlines(): number[];
  now(): number;
  sleep(ms: number): Promise<unknown>;
  log(msg: string): void;
}

export async function watchLoop(w: WatchWindow, s: WatchSteps): Promise<void> {
  const handled = new Set<string>();
  const retryAt = new Map<string, number>();
  const reportedAt = new Map<string, number>();
  let beatAt = -Infinity;
  let settleRetryAt = -Infinity;
  let told: string | undefined;

  const settled = async (waitUntil: number): Promise<boolean> => {
    try {
      await s.settle!(waitUntil);
      return true;
    } catch (e) {
      s.log(`settling failed: ${(e as Error).message}`);
      return false;
    }
  };
  const settleLater = () => {
    settleRetryAt = s.now() + RETRY_MS;
    s.log(`trying to settle again in ${RETRY_MS / MINUTE} min`);
  };
  /** When a contract can next be settled without the record. */
  const nextDeadline = () =>
    s.settle ? Math.max(Math.min(...s.deadlines()) + SETTLE_MARGIN_MS, settleRetryAt) : Infinity;
  /**
   * Settles what is past its deadline. True once that is done: the run then ends, so its results
   * are saved.
   */
  const settledOverdue = async (): Promise<boolean> => {
    if (s.now() < nextDeadline()) return false;
    s.log("a deadline has passed: settling without the record");
    await settled(s.now() + DEADLINE_WAIT_MS);
    if (s.now() < nextDeadline()) {
      s.log("settled at the deadline; the next run goes on watching");
      return true;
    }
    settleLater();
    return false;
  };

  for (;;) {
    let record: Awaited<ReturnType<WatchSteps["record"]>>;
    try {
      record = await s.record();
    } catch (e) {
      // The record may be on chain unseen, so nothing is proposed or settled until a read works.
      s.log(`oracle read failed: ${(e as Error).message}`);
      if (s.now() >= w.stop) return;
      await s.sleep(w.intervalMs);
      continue;
    }

    if (record) {
      if (told !== record.summary) s.log((told = record.summary));
      const open = s.settle !== undefined && s.deadlines().length > 0;
      if (record.saved && !open) return;
      const final = record.finalAt + SETTLE_MARGIN_MS;
      const ready = Math.max(Math.min(final, nextDeadline()), settleRetryAt);
      // While our file lacks some of this release, the time until then goes to its posting, below.
      if (open && (record.saved || s.now() >= Math.min(ready, w.until))) {
        if (ready > w.stop) {
          s.log("that is too late for this run; the next run settles");
          return;
        }
        if (ready > s.now()) {
          s.log(
            `waiting for ${ready === final ? "the challenge window to close" : ready === settleRetryAt ? "another try" : "a deadline to pass"} at ${isoSeconds(ready)}`,
          );
          await s.sleep(ready - s.now());
        }
        if (ready < final) {
          if (await settledOverdue()) return;
        } else {
          if (await settled(w.stop)) return;
          settleLater();
        }
        continue;
      }
    }

    if (await settledOverdue()) return;
    const now = s.now();
    if (now >= w.until) {
      // A market refuses this before its deadline and refunds every stake after it.
      await s.settle?.();
      s.log(
        `watch window closed: ${record ? "our file still lacks some of the release" : "the awaited record never appeared"}`,
      );
      return;
    }
    if (now >= w.stop) {
      s.log("this run's deadline reached; the next run continues");
      return;
    }
    if (now < w.from) {
      const wake = Math.min(w.from, w.stop);
      s.log(`waiting until ${isoSeconds(wake)}`);
      await s.sleep(Math.min(wake - now, 30 * MINUTE));
      continue;
    }

    try {
      for (const p of await s.postings()) {
        if (handled.has(p.tx_hash) || s.now() < (retryAt.get(p.tx_hash) ?? 0)) continue;
        const m = await s.match(p);
        if (!m.matched) {
          if (s.now() - (reportedAt.get(p.tx_hash) ?? -Infinity) > UNMATCHED_REPORT_MS) {
            reportedAt.set(p.tx_hash, s.now());
            s.log(
              `official posting ${p.tx_hash} (${p.posted_at}) memo ${p.memo_hex}: no BEA GDP PDF matches yet${triedLines(m.tried)}`,
            );
          }
          continue;
        }
        s.log(
          `MATCH: posting ${EXPLORER.pubnetTx(p.tx_hash)} memo ${p.memo_hex} = sha256 of ${m.pdf.url}`,
        );
        try {
          await s.propose(p, m.pdf);
          handled.add(p.tx_hash);
        } catch (e) {
          s.log(
            `REFUSED or failed for ${m.pdf.url}: ${(e as Error).message}; trying again in ${RETRY_MS / MINUTE} min`,
          );
          retryAt.set(p.tx_hash, s.now() + RETRY_MS);
        }
      }
    } catch (e) {
      s.log(`poll failed: ${(e as Error).message}`);
    }
    if (s.now() - beatAt > HEARTBEAT_MS) {
      beatAt = s.now();
      s.log(`watching: ${handled.size} posting(s) handled since ${w.since}`);
    }
    await s.sleep(w.intervalMs);
  }
}
