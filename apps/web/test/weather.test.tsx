/** New York's next days: the markets on them, the days before, and the check of a report. */
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hexToBytes, iowaAnswers } from "@first-print/core";
import weatherIndex from "../../../fixtures/weather/index.json";
import { Bets } from "../src/components/Bets";
import { LiveBet } from "../src/components/LiveBet";
import type { MarketRecord, VintageRecord } from "../src/data";
import type { MarketChain } from "../src/market-chain";
import { BET, otherMarkets } from "../src/next";
import { keepAccount } from "../src/test-account";
import { AGAIN_MS, checkReports, dayPairs, pastDays } from "../src/weather";
import { deploymentOf, vintage } from "./builders";
import { noAccount, openFold } from "./helpers";
import { fakeChain, resolved } from "./market-contract";

const chain = vi.hoisted(() => ({ period: vi.fn() }));
vi.mock("../src/chain", async (original) => ({
  ...(await original<typeof import("../src/chain")>()),
  readPeriod: chain.period,
}));

const HOUR = 3_600;
const isoAt = (seconds: number) => new Date(seconds * 1000).toISOString();
const DAY = 24 * HOUR;
/** The day begins in New York at 5:00 UTC. */
const beginning = (iso: string) => Date.parse(`${iso}T05:00:00Z`) / 1000;
const FIRST = beginning("2026-12-26");
const number = (iso: string) => Number(iso.replaceAll("-", ""));

const market = (id: number, iso: string, policy: string, state?: string): MarketRecord => ({
  id,
  name: `nyc-high-${iso}-${id}`,
  question: `Will New York be warmer than 44°F on ${iso}?`,
  series: "NYC_HIGH_TEMP_F",
  period: number(iso),
  policy,
  cmp: "Gt",
  threshold: "44",
  betting_closes_at: beginning(iso),
  resolve_by: beginning(iso) + 3 * DAY,
  create_tx: `t-create-${id}`,
  bets: [{ role: "bettor-yes", side: "Yes", amount: "500000000", tx: `t-${id}` }],
  settle: state ? { state, answer: "{}", tx: `t-settle-${id}` } : undefined,
  claims: [],
});
const YES = '{"tag":"Resolved","values":[{"tag":"Yes"}]}';
/** Two finished days and two that still take bets, on Dec 27. */
const markets = [
  market(4, "2026-12-26", "FirstPrint", YES),
  market(5, "2026-12-26", "Label(MORNING)", YES),
  market(8, "2026-12-28", "FirstPrint"),
  market(9, "2026-12-28", "Label(MORNING)"),
  market(10, "2026-12-29", "FirstPrint"),
  market(11, "2026-12-29", "Label(MORNING)"),
];
const reports = weatherIndex.entries.filter((e) => e.station === "NYC");
const recorded: VintageRecord[] = reports.map((e) => ({
  series: "NYC_HIGH_TEMP_F",
  period: e.period,
  label: e.label,
  attempt: 0,
  value: e.value,
  released_at: Date.parse(e.released_at) / 1000,
  doc_sha256: e.doc_sha256,
  tier: "AttestedOnly",
  source_url: e.url,
  propose_tx: `t-${e.label}`,
}));
const deployment = deploymentOf({ kind: "live", markets, vintages: recorded });
const NOW = beginning("2026-12-27") + 9 * HOUR;

const show = (chain: MarketChain, now = NOW, d = deployment) => {
  const chainFor = () => chain;
  const at = (now: number) => <Bets deployment={d} now={BigInt(now)} chainFor={chainFor} />;
  const view = render(at(now));
  return { ...view, at: (now: number) => view.rerender(at(now)) };
};
const HIGH = "New York’s high, ";
const days = () =>
  within(screen.getByRole("group", { name: "Bet on" }))
    .getAllByRole("button")
    .map((b) => [b.textContent.replace(HIGH, ""), b.getAttribute("aria-pressed")]);
const pick = (day: string) =>
  fireEvent.click(screen.getByRole("button", { name: `${HIGH}${day}` }));
/** The table of the days before, which is closed until someone wants it. */
const pastRows = () => within(openFold("The last days in New York")).getAllByRole("row").slice(1);
const row = (name: string) => within(screen.getByRole("article", { name: new RegExp(name) }));
const textOf = (file: string) => readFileSync(`${__dirname}/../../../fixtures/weather/${file}`);

beforeEach(() => {
  noAccount();
  chain.period.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the markets on New York's days", () => {
  it("stand in pairs by day, the evening's report first, and in no other list of the page", () => {
    const pairs = dayPairs(deployment);
    expect(pairs.map((p) => [p.period, ...p.contests.map((c) => c.record.id)])).toEqual([
      [20261226, 4, 5],
      [20261228, 8, 9],
      [20261229, 10, 11],
    ]);
    expect(pairs[0]!.contests.map((c) => [c.version, c.releasedAt])).toEqual([
      ["Evening report", "2026-12-26T21:30:00.000Z"],
      ["Morning report", "2026-12-27T06:30:00.000Z"],
    ]);
    expect(otherMarkets(deployment)).toEqual([]);
  });

  it("need both reports' markets", () => {
    const one = { ...deployment, markets: markets.filter((m) => m.id !== 9) };
    expect(dayPairs(one).map((p) => p.period)).toEqual([20261226, 20261229]);
  });

  it("have their usual times close to when the reports came out", () => {
    const [pair] = dayPairs(deployment);
    for (const [i, r] of reports.entries())
      expect(
        Math.abs(Date.parse(pair!.contests[i]!.releasedAt) - Date.parse(r.released_at)),
      ).toBeLessThan(HOUR * 1000);
  });

  it("aren't shown for a deployment without them", () => {
    expect(show(fakeChain().chain, NOW, deploymentOf()).container.textContent).toBe("");
  });
});

describe("the section", () => {
  it("opens on the next day that takes bets, and offers the one after it", () => {
    show(fakeChain().chain);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
      "Bet on a number that isn’t out yet",
    );
    expect(days()).toEqual([
      ["Dec 28", "true"],
      ["Dec 29", "false"],
    ]);
    pick("Dec 29");
    expect(screen.getByRole("article", { name: "Evening report, market 10" })).toBeTruthy();
    expect(row("Morning report").getByText(/^Out about Dec 30, 2026, 06:30 UTC$/)).toBeTruthy();
  });

  it("takes a bet from an account that it makes, and keeps that day in reach when it has begun", async () => {
    const f = fakeChain();
    const page = show(f.chain);
    await waitFor(() => expect(row("Morning report").getAllByText(/Pays 18.3/)).toHaveLength(2));
    fireEvent.click(row("Morning report").getByRole("button", { name: /on YES/ }));
    await waitFor(() => expect(f.calls).toContain("bet 9 Yes"));
    await waitFor(() =>
      expect(screen.getByRole("link", { name: "the link to it" }).getAttribute("href")).toMatch(
        /\/weather$/,
      ),
    );
    page.at(beginning("2026-12-28"));
    await waitFor(() =>
      expect(days()).toEqual([
        ["Dec 28, closed", "true"],
        ["Dec 29", "false"],
      ]),
    );
    expect(row("Morning report").queryByRole("button", { name: /Bet/ })).toBeNull();
  });

  it("stays on its day when that one closes, so that no click bets on another day", async () => {
    const f = fakeChain();
    const page = show(f.chain);
    await waitFor(() => expect(row("Evening report").getAllByText(/Pays 18.3/)).toHaveLength(2));
    page.at(beginning("2026-12-28"));
    expect(days()).toEqual([
      ["Dec 28, closed", "true"],
      ["Dec 29", "false"],
    ]);
    expect(screen.queryByRole("button", { name: /Bet/ })).toBeNull();
  });

  it("takes one bet at a time, also when the visitor looks at another day meanwhile", async () => {
    let land = () => {};
    const f = fakeChain();
    const { bet } = f.chain;
    f.chain.bet = async (...a) => {
      await new Promise<void>((r) => (land = r));
      return bet(...a);
    };
    show(f.chain);
    await waitFor(() => expect(row("Evening report").getAllByText(/Pays 18.3/)).toHaveLength(2));
    fireEvent.click(row("Evening report").getByRole("button", { name: /on YES/ }));
    await waitFor(() => expect(screen.getByText("Placing the bet…")).toBeTruthy());
    pick("Dec 29");
    fireEvent.click(row("Evening report").getByRole("button", { name: /on YES/ }));
    pick("Dec 28");
    expect(screen.getByText("Placing the bet…")).toBeTruthy();
    fireEvent.click(row("Evening report").getByRole("button", { name: /on YES/ }));
    land();
    await waitFor(() => expect(screen.getByText(/^You bet 10 XLM on YES/)).toBeTruthy());
    expect(f.calls.filter((c) => c.startsWith("bet"))).toEqual(["bet 8 Yes"]);
  });

  it("names a day with a win of the visitor's, so they see what became of it and collect", async () => {
    const kp = Keypair.random();
    keepAccount(kp);
    const f = fakeChain();
    f.positions.set(`5/${kp.publicKey()}`, { yes: BET, no: 0n, claimed: false });
    f.markets.set(5n, {
      ...(await f.chain.market(5n)),
      state: resolved("Yes"),
      answer: {
        tag: "Answered",
        values: [{ tag: "Ready", values: [47n, "MORNING", 1_798_353_300n] }],
      },
    });
    show(f.chain);
    await waitFor(() => expect(days()[0]).toEqual(["Dec 26, collect", "false"]));
    expect(days()[1]).toEqual(["Dec 28", "true"]);
    pick("Dec 26, collect");
    await waitFor(() =>
      expect(
        row("Morning report").getByText("Settled on 47°F, out Dec 27, 2026, 06:35 UTC"),
      ).toBeTruthy(),
    );
    fireEvent.click(row("Morning report").getByRole("button", { name: /Collect/ }));
    await waitFor(() => expect(f.calls).toContain("claim 5"));
  });

  it("asks again for a day that gave no answer, and says so until then", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const kp = Keypair.random();
      keepAccount(kp);
      const f = fakeChain();
      f.positions.set(`4/${kp.publicKey()}`, { yes: BET, no: 0n, claimed: false });
      const { position } = f.chain;
      let down = true;
      f.chain.position = async (id, pk) => {
        if (down && id === 4n) throw new Error("socket hang up");
        return position(id, pk);
      };
      show(f.chain);
      const again = /^Some of your earlier bets couldn’t be read/;
      await waitFor(() => expect(screen.getByText(again)).toBeTruthy());
      down = false;
      await vi.advanceTimersByTimeAsync(AGAIN_MS.failed);
      await waitFor(() => expect(days()[0]).toEqual(["Dec 26, your bet", "false"]));
      expect(screen.queryByText(again)).toBeNull();
      // The market settles while the page is open.
      f.markets.set(4n, { ...(await f.chain.market(4n)), state: resolved("Yes") });
      await vi.advanceTimersByTimeAsync(AGAIN_MS.waits);
      await waitFor(() => expect(days()[0]).toEqual(["Dec 26, collect", "false"]));
    } finally {
      vi.useRealTimers();
    }
  });

  it("offers a win of any age, and a lost bet for a week", async () => {
    const kp = Keypair.random();
    keepAccount(kp);
    const f = fakeChain();
    const settled = async (id: number, side: "Yes" | "No") => {
      f.positions.set(`${id}/${kp.publicKey()}`, { yes: BET, no: 0n, claimed: false });
      f.markets.set(BigInt(id), {
        ...(await f.chain.market(BigInt(id))),
        state: resolved(side),
      });
    };
    const past = Array.from({ length: 9 }, (_, i) => `2026-12-${18 + i}`);
    const old = past.flatMap((iso, i) => [
      market(100 + 2 * i, iso, "FirstPrint", YES),
      market(101 + 2 * i, iso, "Label(MORNING)", YES),
    ]);
    await settled(100, "Yes"); // Dec 18, won
    await settled(102, "No"); // Dec 19, lost
    await settled(116, "No"); // Dec 26, lost
    show(f.chain, NOW, { ...deployment, markets: [...old, ...markets.slice(2)] });
    await waitFor(() =>
      expect(days().map(([name]) => name)).toEqual([
        "Dec 18, collect",
        "Dec 26, your bet",
        "Dec 28",
        "Dec 29",
      ]),
    );
  });

  it("promises no new days once there are none", () => {
    const page = show(fakeChain().chain);
    expect(page.container.textContent).toContain("New York’s open every day.");
    page.at(beginning("2026-12-30"));
    expect(page.container.textContent).not.toContain("New York’s open every day.");
  });

  it("offers to settle a market once its report can be final, not before", async () => {
    const f = fakeChain();
    const d = { ...deployment, markets: markets.filter((m) => m.period === 20261228) };
    const evening = beginning("2026-12-28") + 16.5 * HOUR;
    const page = show(f.chain, evening + 2 * HOUR - 1, d);
    await waitFor(() => expect(row("Evening report").getByText("WAIT")).toBeTruthy());
    expect(screen.queryByRole("button", { name: /Settle/ })).toBeNull();
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
      "One number, a market on each version",
    );
    page.at(evening + 2 * HOUR);
    expect(row("Evening report").getByRole("button", { name: /Settle/ })).toBeTruthy();
    expect(row("Morning report").queryByRole("button", { name: /Settle/ })).toBeNull();
  });
});

describe("the line on the next live bet", () => {
  const says = (now: number, d = deployment) => {
    vi.useFakeTimers({ now: now * 1000 });
    try {
      return render(<LiveBet deployment={d} />).container.textContent;
    } finally {
      vi.useRealTimers();
    }
  };

  it("is on the next day that takes bets, and says when the last day was settled", () => {
    const half = market(6, "2026-12-27", "FirstPrint", YES);
    const waits = market(7, "2026-12-27", "Label(MORNING)");
    const txs = [
      { label: "settle market #4", hash: "t-settle-4", ledger: 1, at: isoAt(NOW - 12 * HOUR) },
      { label: "settle market #5", hash: "t-settle-5", ledger: 2, at: isoAt(NOW - 5 * HOUR) },
    ];
    expect(says(NOW, { ...deployment, markets: [...markets, half, waits], txs })).toBe(
      "Live now: Will New York be warmer than 44°F on 2026-12-28? Bets close in 15 hours. Dec 26’s two markets settled by themselves 5 hours ago.",
    );
    const [next, ...settled] = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(next).toBe("#bets");
    expect(settled.map((href) => href!.split("/").pop())).toEqual(["t-settle-5"]);
  });

  it("says less when a day hasn't ended yet, or when it isn't on record at what time it did", () => {
    const open = markets.filter((m) => m.period > 20261226);
    expect(says(NOW, { ...deployment, markets: open })).toMatch(/close in 15 hours\.$/);
    expect(says(NOW)).toMatch(/two markets settled by themselves\.$/);
  });

  it("isn't there when no day takes bets", () => {
    expect(says(beginning("2026-12-29"))).toBe("");
    expect(says(NOW, deploymentOf())).toBe("");
  });
});

describe("the days before", () => {
  it("are listed from the last one back, with every report and what was paid on it", () => {
    const older = { ...recorded[0]!, period: 20261222, value: "-3" };
    const d = { ...deployment, vintages: [older, ...recorded] };
    expect(pastDays(d, NOW).map((x) => [x.period, x.reports.length])).toEqual([
      [20261226, 2],
      [20261222, 1],
    ]);
    show(fakeChain().chain, NOW, d);
    const cells = pastRows().map((r) => [...r.children].slice(0, 4).map((c) => c.textContent));
    expect(cells).toEqual([
      ["Dec 26", "Warmer than 44°F?", "47°FYES", "47°FYES"],
      ["Dec 22", "No market", "−3°F", "None"],
    ]);
    expect(
      screen.getAllByRole("link", { name: "47°F" }).map((a) => a.getAttribute("href")),
    ).toEqual(reports.map((r) => r.url));
  });

  it("say that a report is awaited, and that there is none once its market has given up", () => {
    const cells = () => [...pastRows()[0]!.children].slice(2, 4).map((c) => c.textContent);
    const page = show(fakeChain().chain, beginning("2026-12-28"));
    expect(cells()).toEqual(["Not yetWaits", "Not yetWaits"]);
    page.unmount();
    const VOID = '{"tag":"Void"}';
    const voided = [
      market(8, "2026-12-28", "FirstPrint", VOID),
      market(9, "2026-12-28", "Label(MORNING)"),
    ];
    const late = show(fakeChain().chain, beginning("2026-12-29"), {
      ...deployment,
      markets: voided,
    });
    expect(cells()).toEqual(["NoneVOID", "Not yetWaits"]);
    late.at(beginning("2026-12-31"));
    expect(cells()).toEqual(["NoneVOID", "NoneWaits"]);
  });

  it("include one that has begun, whose reports are still to come", () => {
    expect(pastDays(deployment, beginning("2026-12-28")).map((x) => x.period)).toEqual([
      20261228, 20261226,
    ]);
    expect(pastDays(deployment, FIRST - 1).map((x) => x.pair)).toEqual([undefined]);
  });
});

describe("the check of a day's reports", () => {
  const onChain = (over: Partial<Record<string, bigint>> = {}) => ({
    vintages: recorded.map((r) => {
      const v = vintage(r.label, over[r.label] ?? BigInt(r.value), "00".repeat(32), {
        tag: "Final",
        values: undefined,
      });
      return { ...v, input: { ...v.input, doc_sha256: hexToBytes(r.doc_sha256) } };
    }),
  });
  /** The archive, with the committed copies of the reports. */
  const archive = (change = (text: string) => text) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const e = reports.find((r) => iowaAnswers(r.url) === url)!;
        return new Response(change(textOf(e.file).toString("latin1")));
      }),
    );

  it("reads the texts and the oracle in the browser, and says that they match", async () => {
    archive();
    chain.period.mockResolvedValue(onChain());
    show(fakeChain().chain);
    openFold("The last days in New York");
    fireEvent.click(
      screen.getByRole("button", { name: "Check in your browser: the reports of Dec 26" }),
    );
    await waitFor(() =>
      expect(
        screen.getByText(
          "Your browser read the reports and the oracle. The highs and the texts’ hashes match.",
        ),
      ).toBeTruthy(),
    );
    expect(chain.period).toHaveBeenCalledWith(deployment, "NYC_HIGH_TEMP_F", 20261226);
  });

  it("names the report that the oracle holds another figure or another text of", async () => {
    archive();
    chain.period.mockResolvedValue(onChain({ MORNING: 48n }));
    const morning = {
      ok: false,
      text: "The morning report doesn’t say what the oracle holds.",
    };
    expect(await checkReports(deployment, recorded)).toEqual(morning);
    // A figure that was thrown out isn't what the oracle holds.
    const right = onChain().vintages;
    const thrown = onChain({ MORNING: 48n }).vintages.map((v) => ({
      ...v,
      status: { tag: "Voided" as const, values: undefined },
    }));
    chain.period.mockResolvedValue({ vintages: [...right, thrown[1]!] });
    expect((await checkReports(deployment, recorded)).ok).toBe(true);
    archive((text) => text.replace("YESTERDAY", "YESTERDAY "));
    chain.period.mockResolvedValue(onChain());
    expect((await checkReports(deployment, recorded)).ok).toBe(true);
    archive((text) => text.replace("RECORD", "REC0RD"));
    expect((await checkReports(deployment, recorded)).ok).toBe(false);
  });

  it("claims nothing when the archive doesn't answer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("busy", { status: 503 })),
    );
    chain.period.mockResolvedValue(onChain());
    show(fakeChain().chain);
    openFold("The last days in New York");
    fireEvent.click(
      screen.getByRole("button", { name: "Check in your browser: the reports of Dec 26" }),
    );
    await waitFor(() => expect(screen.getByText(/^Not checked: the reports/)).toBeTruthy());
  });
});
