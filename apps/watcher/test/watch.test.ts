import { describe, expect, it, vi } from "vitest";
import type { OfficialPosting } from "@first-print/core";
import {
  RETRY_MS,
  watchLoop,
  type DownloadedPdf,
  type LiveMatch,
  type WatchSteps,
  type WatchWindow,
} from "../src/index";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const START = Date.parse("2026-12-23T13:25:00Z");
const WINDOW: WatchWindow = {
  since: "2026-12-23T00:00:00Z",
  from: START,
  until: START + 10 * HOUR,
  stop: START + 20 * HOUR,
  intervalMs: MINUTE,
};
const POSTING = {
  tx_hash: "a".repeat(64),
  posted_at: "2026-12-23T16:00:00Z",
  memo_hex: "b".repeat(64),
} as OfficialPosting;
const PDF = { url: "https://bea.test/gdp3q26-3rd.pdf", sha256: POSTING.memo_hex } as DownloadedPdf;
const MATCHED: LiveMatch = { matched: true, pdf: PDF };
const THIRD = { summary: "THIRD is on chain", saved: true };

/**
 * Steps on a clock that only `sleep` moves, with one market to settle. The posting appears at
 * `postedAt`.
 */
function rig(over: Partial<WatchSteps> = {}, postedAt = START + HOUR) {
  let t = START;
  let open = [WINDOW.until + HOUR];
  const lines: string[] = [];
  const settledAt: Array<{ at: number; waitUntil: number | undefined }> = [];
  const steps = {
    record: vi.fn<WatchSteps["record"]>(async () => undefined),
    postings: vi.fn<WatchSteps["postings"]>(async () => (t >= postedAt ? [POSTING] : [])),
    match: vi.fn<WatchSteps["match"]>(async () => MATCHED),
    propose: vi.fn<WatchSteps["propose"]>(async () => {}),
    settle: async (waitUntil?: number) => {
      settledAt.push({ at: t, waitUntil });
      open = [];
    },
    deadlines: (): number[] => open,
    now: () => t,
    sleep: async (ms: number) => {
      t += ms;
    },
    log: (m: string) => {
      lines.push(m);
    },
    ...over,
  };
  return { steps, lines, settledAt, now: () => t };
}

describe("watchLoop", () => {
  it("proposes a matching posting once and settles after the challenge window", async () => {
    let finalAt: number | undefined;
    const r = rig({
      record: async () => (finalAt === undefined ? undefined : { ...THIRD, finalAt }),
      propose: async () => {
        finalAt = r.now() + HOUR;
      },
    });
    await watchLoop(WINDOW, r.steps);
    expect(r.settledAt).toEqual([{ at: START + 2 * HOUR + 15_000, waitUntil: WINDOW.stop }]);
    expect(r.lines.filter((l) => l.startsWith("MATCH"))).toHaveLength(1);
  });

  it("tries again when settling fails after the record is final", async () => {
    const finalAt = START + HOUR;
    const settledAt: number[] = [];
    const r = rig({
      record: async () => ({ ...THIRD, finalAt }),
      settle: async () => {
        settledAt.push(r.now());
        if (settledAt.length < 3) throw new Error("RPC unreachable");
      },
    });
    await watchLoop(WINDOW, r.steps);
    const first = finalAt + 15_000;
    expect(settledAt).toEqual([first, first + RETRY_MS, first + 2 * RETRY_MS]);
    expect(r.lines.filter((l) => l === "settling failed: RPC unreachable")).toHaveLength(2);
    expect(r.lines).toContain("waiting for another try at 2026-12-23T14:35:15Z");
  });

  it("leaves a settlement that keeps failing to the next run", async () => {
    const r = rig({
      record: async () => ({ ...THIRD, finalAt: START }),
      settle: async () => {
        throw new Error("RPC unreachable");
      },
    });
    await watchLoop({ ...WINDOW, stop: START + 25 * MINUTE }, r.steps);
    expect(r.lines.filter((l) => l.startsWith("settling failed"))).toHaveLength(3);
    expect(r.lines.at(-1)).toBe("that is too late for this run; the next run settles");
  });

  describe("while our file lacks some of the release", () => {
    /**
     * The first proposal lands an hour in; `parts` says after how many tries all of it is saved.
     */
    const release = (parts: number) => {
      const triedAt: number[] = [];
      const r = rig({
        record: async () =>
          triedAt.length
            ? { ...THIRD, finalAt: START + 2 * HOUR, saved: triedAt.length >= parts }
            : undefined,
        propose: async () => {
          triedAt.push(r.now());
          if (triedAt.length < parts)
            throw new Error("growth is recorded, PCE prices aren't: RPC unreachable");
        },
      });
      return { r, triedAt };
    };

    it("proposes the rest again during the challenge window, then settles on time", async () => {
      const { r, triedAt } = release(3);
      await watchLoop(WINDOW, r.steps);
      expect(triedAt).toEqual([0, 1, 2].map((n) => START + HOUR + n * RETRY_MS));
      expect(r.settledAt.map((s) => s.at)).toEqual([START + 2 * HOUR + 15_000]);
      expect(r.lines.filter((l) => l === THIRD.summary)).toHaveLength(1);
    });

    it("settles once the record is final, whatever is still missing", async () => {
      const { r, triedAt } = release(Infinity);
      await watchLoop(WINDOW, r.steps);
      const settled = START + 2 * HOUR + MINUTE; // the first poll after the 15 s margin
      expect(r.settledAt.map((s) => s.at)).toEqual([settled]);

      // The next run has nothing to settle, and goes on trying until the window closes.
      const before = triedAt.length;
      await watchLoop(WINDOW, r.steps);
      expect(triedAt.length - before).toBe(Math.ceil((WINDOW.until - settled) / RETRY_MS));
      expect(r.lines.at(-1)).toBe("watch window closed: our file still lacks some of the release");
    });

    it("saves a record that an earlier run lost, although it is on chain", async () => {
      let saved = false;
      const r = rig(
        {
          record: async () => ({ ...THIRD, finalAt: START + 2 * HOUR, saved }),
          propose: vi.fn(async () => {
            saved = true;
          }),
        },
        START,
      );
      await watchLoop(WINDOW, r.steps);
      expect(r.steps.propose).toHaveBeenCalledTimes(1);
      expect(r.settledAt).toHaveLength(1);
    });

    it("still waits for the challenge window when the watch window closes first", async () => {
      const finalAt = WINDOW.until + 30 * MINUTE;
      const r = rig({ record: async () => ({ ...THIRD, finalAt, saved: false }) }, Infinity);
      await watchLoop(WINDOW, r.steps);
      expect(r.settledAt).toEqual([{ at: finalAt + 15_000, waitUntil: WINDOW.stop }]);
    });
  });

  it("tries a failed proposal again in the same run", async () => {
    const triedAt: number[] = [];
    const r = rig({
      propose: async () => {
        triedAt.push(r.now());
        if (triedAt.length === 1) throw new Error("RPC unreachable");
      },
    });
    await watchLoop(WINDOW, r.steps);
    expect(triedAt).toEqual([START + HOUR, START + HOUR + RETRY_MS]);
    expect(r.lines).toContain(
      `REFUSED or failed for ${PDF.url}: RPC unreachable; trying again in 10 min`,
    );
  });

  it("neither proposes nor settles while the oracle can't be read", async () => {
    const down = START + 12 * HOUR;
    const r = rig(
      {
        record: async () => {
          if (r.now() < down) throw new Error("RPC unreachable");
          return undefined;
        },
      },
      START,
    );
    await watchLoop(WINDOW, r.steps);
    expect(r.steps.propose).not.toHaveBeenCalled();
    expect(r.settledAt.map((s) => s.at)).toEqual([down]);
  });

  it("settles once when the window closes without the record, which refunds an expired market", async () => {
    const r = rig({}, Infinity);
    await watchLoop(WINDOW, r.steps);
    expect(r.settledAt).toEqual([{ at: WINDOW.until, waitUntil: undefined }]);
    expect(r.lines.at(-1)).toBe("watch window closed: the awaited record never appeared");
  });

  it("settles a record from the last minutes of the window in the same run", async () => {
    const finalAt = WINDOW.until + 30 * MINUTE;
    const r = rig({ record: async () => ({ ...THIRD, finalAt }) });
    await watchLoop(WINDOW, r.steps);
    expect(r.settledAt).toEqual([{ at: finalAt + 15_000, waitUntil: WINDOW.stop }]);
  });

  it("settles at a contract's own deadline without the record, and ends so the result is saved", async () => {
    let open = [START + 3 * HOUR];
    const settledAt: number[] = [];
    const r = rig(
      {
        deadlines: () => open,
        settle: async () => {
          settledAt.push(r.now());
          open = [];
        },
      },
      Infinity,
    );
    await watchLoop(WINDOW, r.steps);
    expect(settledAt).toEqual([START + 3 * HOUR + MINUTE]); // the first poll after the 15 s margin
    expect(r.lines.at(-1)).toBe("settled at the deadline; the next run goes on watching");

    // The next run finds no open deadline, keeps polling, and still records a late posting.
    const late = rig({ deadlines: () => open }, START + 5 * HOUR);
    await watchLoop(WINDOW, late.steps);
    expect(late.steps.propose).toHaveBeenCalledTimes(1);
  });

  it("settles at the deadline when the record is final only after it", async () => {
    const deadline = START + 2 * HOUR;
    let open = [deadline];
    const settledAt: number[] = [];
    const r = rig({
      record: async () => ({ ...THIRD, finalAt: deadline + 30 * MINUTE }),
      deadlines: () => open,
      settle: async () => {
        settledAt.push(r.now());
        open = [];
      },
    });
    await watchLoop(WINDOW, r.steps);
    expect(settledAt).toEqual([deadline + 15_000]);
    expect(r.lines).toContain("waiting for a deadline to pass at 2026-12-23T15:25:15Z");
    await watchLoop({ ...WINDOW, from: r.now() }, r.steps);
    expect(settledAt).toHaveLength(1);
  });

  it("tries again after a settlement that failed at the deadline, and keeps watching meanwhile", async () => {
    const deadline = START + 2 * HOUR;
    let open = [deadline];
    const settledAt: number[] = [];
    let polls = 0;
    const r = rig({
      postings: async () => {
        polls++;
        return [];
      },
      deadlines: () => open,
      settle: async () => {
        settledAt.push(r.now());
        if (settledAt.length === 1) throw new Error("RPC unreachable");
        if (settledAt.length === 3) open = [];
      },
    });
    await watchLoop(WINDOW, r.steps);
    const first = deadline + MINUTE;
    expect(settledAt).toEqual([first, first + RETRY_MS, first + 2 * RETRY_MS]);
    expect(r.lines).toContain("settling failed: RPC unreachable");
    expect(polls).toBe(settledAt[2]! / MINUTE - START / MINUTE);
  });

  it("leaves the rest to the next run when this one must end", async () => {
    const short = { ...WINDOW, stop: START + HOUR };
    const idle = rig({}, Infinity);
    await watchLoop(short, idle.steps);
    expect(idle.lines.at(-1)).toBe("this run's deadline reached; the next run continues");
    const pending = rig({ record: async () => ({ ...THIRD, finalAt: short.stop }) });
    await watchLoop(short, pending.steps);
    expect(pending.lines.at(-1)).toBe("that is too late for this run; the next run settles");
    expect([...idle.settledAt, ...pending.settledAt]).toEqual([]);
  });

  it("keeps polling when a posting matches no PDF yet, and reports it at most every 15 minutes", async () => {
    const r = rig({
      match: vi.fn(async () =>
        r.now() < START + 2 * HOUR
          ? { matched: false as const, tried: [{ url: PDF.url, error: "HTTP 404" }] }
          : MATCHED,
      ),
    });
    await watchLoop(WINDOW, r.steps);
    const reports = r.lines.filter((l) => l.includes("no BEA GDP PDF matches yet"));
    expect(reports).toHaveLength(4);
    expect(reports[0]).toContain(`\n    ${PDF.url}: HTTP 404`);
    expect(r.steps.propose).toHaveBeenCalledTimes(1);
  });

  it("waits for the window to open, and only records when it has nothing to settle with", async () => {
    const later = { ...WINDOW, from: START + HOUR };
    const r = rig({
      settle: undefined,
      record: async () => (r.now() >= later.from ? { ...THIRD, finalAt: 0 } : undefined),
    });
    await watchLoop(later, r.steps);
    expect(r.steps.postings).not.toHaveBeenCalled();
    expect(r.lines).toEqual([
      "waiting until 2026-12-23T14:25:00Z",
      "waiting until 2026-12-23T14:25:00Z",
      "THIRD is on chain",
    ]);
  });
});
