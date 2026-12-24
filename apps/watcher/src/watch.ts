/**
 * The loop behind `watch` (SPEC §6.2): poll the official postings until the
 * awaited record is on chain, the window closes, or this run's time is up.
 * Everything that touches a network or the clock is passed in, so tests can
 * drive it.
 */
import { EXPLORER, type OfficialPosting } from "@first-print/core";
import type { DownloadedPdf } from "./bea";
import type { LiveMatch } from "./poll";

const MINUTE = 60_000;
/** How long a failed proposal waits for its next try. The next run may be hours away. */
export const RETRY_MS = 10 * MINUTE;
const HEARTBEAT_MS = 10 * MINUTE;
const UNMATCHED_REPORT_MS = 15 * MINUTE;
/** Lets the ledger's clock pass the end of the challenge window before settling. */
const SETTLE_MARGIN_MS = 15_000;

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
  /** The awaited record, once it is on chain. Throws when the oracle can't be read. */
  record(): Promise<{ summary: string; finalAt: number } | undefined>;
  /** Official postings since the window's `since`, oldest first. */
  postings(): Promise<OfficialPosting[]>;
  match(p: OfficialPosting): Promise<LiveMatch>;
  /** Extracts, attests and proposes. Throws when it refuses or a call fails. */
  propose(p: OfficialPosting, pdf: DownloadedPdf): Promise<void>;
  /** Settles what can be settled, asking again until `waitUntil`. Without it the watch only records. */
  settle?: ((waitUntil?: number) => Promise<void>) | undefined;
  now(): number;
  sleep(ms: number): Promise<unknown>;
  log(msg: string): void;
}

const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

export async function watchLoop(w: WatchWindow, s: WatchSteps): Promise<void> {
  const handled = new Set<string>();
  const retryAt = new Map<string, number>();
  const reportedAt = new Map<string, number>();
  let beatAt = -Infinity;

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
      s.log(record.summary);
      if (!s.settle) return;
      const ready = record.finalAt + SETTLE_MARGIN_MS;
      if (ready > w.stop) {
        s.log("the challenge window ends after this run's deadline; the next run settles");
        return;
      }
      if (ready > s.now()) {
        s.log(`waiting for the challenge window to close at ${iso(ready)}`);
        await s.sleep(ready - s.now());
      }
      await s.settle(w.stop);
      return;
    }

    const now = s.now();
    if (now >= w.until) {
      // A market refuses this before its deadline and refunds every stake after it.
      await s.settle?.();
      s.log("watch window closed: the awaited record never appeared");
      return;
    }
    if (now >= w.stop) {
      s.log("this run's deadline reached; the next run continues");
      return;
    }
    if (now < w.from) {
      const wake = Math.min(w.from, w.stop);
      s.log(`waiting until ${iso(wake)}`);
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
            const tried = m.tried.map((t) => `\n    ${t.url}: ${t.result}`).join("");
            s.log(`official posting ${p.tx_hash} (${p.posted_at}) memo ${p.memo_hex}: no BEA GDP PDF matches yet${tried}`);
          }
          continue;
        }
        s.log(`MATCH: posting ${EXPLORER.pubnetTx(p.tx_hash)} memo ${p.memo_hex} = sha256 of ${m.pdf.url}`);
        try {
          await s.propose(p, m.pdf);
          handled.add(p.tx_hash);
        } catch (e) {
          s.log(`REFUSED or failed for ${m.pdf.url}: ${(e as Error).message}; trying again in ${RETRY_MS / MINUTE} min`);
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
