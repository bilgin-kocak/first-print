/** The evening that the page opens with: its numbers, the chart, and the bet settled both ways. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Aid, Outcome } from "@first-print/bindings/aid";
import { ContractCallError, FriendbotError, TransactionFailedError } from "@first-print/chain/tx";
import type { AidChain } from "../src/aid-chain";
import { newBetRun, runBothWays } from "../src/both-ways";
import { Evening } from "../src/components/Evening";
import { ParisBet, betResult } from "../src/components/ParisBet";
import { PARIS } from "../src/data";
import {
  COMPLAINT,
  EVENING,
  EVENING_DAY,
  JUMP,
  LINE,
  ON_ORACLE,
  READINGS,
  RECORDED,
  REPORTED,
  TRADER,
  celsius,
  readings,
} from "../src/paris";
import weather from "../../../deployments/testnet-weather.json";
import evidence from "../../../fixtures/markets/paris.json";
import { deploymentOf } from "./builders";
import { ROOT, later, losing } from "./helpers";

const XLM = 10_000_000n;
const plain = (s: string | null | undefined) => (s ?? "").replaceAll("\u00a0", " ");
const texts = (selector: string) =>
  [...document.querySelectorAll(selector)].map((e) => plain(e.textContent));

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(Element.prototype, "scrollIntoView");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the evening", () => {
  it("has 48 reports, and one of them is why the two numbers differ", () => {
    expect(READINGS).toHaveLength(48);
    expect([READINGS[0]!.at, READINGS.at(-1)!.at]).toEqual(["00:00", "23:30"]);
    expect(READINGS.slice(JUMP - 1, JUMP + 2)).toEqual([
      { at: "21:00", degrees: 16 },
      { at: "21:30", degrees: 22 },
      { at: "22:00", degrees: 16 },
    ]);
    const others = READINGS.filter((_, i) => i !== JUMP).map((r) => BigInt(r.degrees * 10));
    expect(others.every((t) => t < RECORDED.value)).toBe(true);
    expect([RECORDED.value < LINE, LINE <= REPORTED.value]).toEqual([true, true]);
    expect(PARIS.labels.map((l) => (l === "REPORTS" ? REPORTED : RECORDED).label)).toEqual(
      PARIS.labels,
    );
  });

  it("is replayed: both numbers went onto the live oracle on the day that the page names", () => {
    const sent = weather.txs.filter((t) => t.label.startsWith(`propose ${PARIS.id} ${EVENING} `));
    expect(sent.map((t) => t.label.split(" ")[3])).toEqual(PARIS.labels);
    expect(sent.map((t) => t.at.slice(0, 10))).toEqual([ON_ORACLE, ON_ORACLE]);
  });

  it("was paid on the jump, within hours, by a rule that ignores later corrections", () => {
    const { days, sentence } = evidence.polymarket;
    const day = days.find((d) => d.period === EVENING)!;
    expect(BigInt(day.paid * 10)).toBe(REPORTED.value);
    expect(day.paid_at.slice(0, 10)).toBe("2026-04-16");
    expect(String(EVENING)).toBe(EVENING_DAY.replaceAll("-", ""));
    expect(sentence).toContain("will not be considered");
    expect(COMPLAINT.quote).toContain("possible tampering");
    const said = evidence.press.filter((p) => p.url === TRADER.url).map((p) => p.quote);
    expect(said.some((q) => q.startsWith(`The trader bet ${TRADER.stake} that`))).toBe(true);
    expect(said.some((q) => q.includes(`netted ${TRADER.profit} in profit`))).toBe(true);
  });

  it("is one of the two days on which rounding doesn't explain the difference", () => {
    const { days, same, one_apart, further_apart } = evidence.compared;
    expect(further_apart).toHaveLength(2);
    expect(same + one_apart + further_apart.length).toBe(days);
  });

  it("is read from the reports as they are, or not at all", () => {
    const csv = readFileSync(join(ROOT, "fixtures/paris/LFPG-20260415.csv"), "utf8");
    expect(readings(csv)).toEqual(READINGS);
    const lines = csv.trimEnd().split("\n");
    expect(() => readings(lines.slice(0, -1).join("\n"))).toThrow("47 reports in a day");
    const cold = lines.with(1, lines[1]!.replace(/ \d{2}\/(\d{2}) Q/, " M03/M05 Q"));
    expect(readings(cold.join("\n"))[0]!.degrees).toBe(-3);
    const mute = lines.with(1, lines[1]!.replace(/ \d{2}\/\d{2} Q/, " //// Q"));
    expect(() => readings(mute.join("\n"))).toThrow("no temperature in");
  });

  it("is written in degrees, with a decimal only where there is one", () => {
    expect([220n, 189n, 500n, -5n].map((t) => plain(celsius(t)))).toEqual([
      "22 °C",
      "18.9 °C",
      "50 °C",
      "-0.5 °C",
    ]);
  });
});

describe("the chart", () => {
  const slider = () => screen.getByRole<HTMLInputElement>("slider");

  it("opens on the report that was paid on, and names the line and the record", () => {
    render(<Evening />);
    expect(slider().getAttribute("aria-valuetext")).toBe("21:30, 22 °C");
    expect(texts("figcaption strong")).toEqual(["21:30 22 °C"]);
    expect(texts(".evening-line")).toEqual([
      "Our test bet: 20 °C or more",
      "Official record: 18.9 °C",
    ]);
    expect(texts(".evening-peak")).toEqual(["22 °C at 21:30, in one report"]);
    expect(document.querySelector(".evening-dot.is-jump")).not.toBeNull();
  });

  it("reads every report to the keyboard and to the pointer", () => {
    render(<Evening />);
    fireEvent.change(slider(), { target: { value: "0" } });
    expect(slider().getAttribute("aria-valuetext")).toBe("00:00, 12 °C");
    expect(document.querySelector(".evening-dot.is-jump")).toBeNull();

    const plot = document.querySelector<HTMLElement>(".evening-plot")!;
    vi.spyOn(plot, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 0, 470, 200));
    fireEvent.pointerMove(plot, { clientX: 100 + 24 * 10 });
    expect(texts("figcaption strong")).toEqual([`12:00 ${READINGS[24]!.degrees} °C`]);
    for (const [clientX, at] of [
      [0, "00:00"],
      [9_999, "23:30"],
    ] as const) {
      fireEvent.pointerDown(plot, { clientX });
      expect(texts("figcaption strong")[0]).toContain(at);
    }
    fireEvent.pointerLeave(plot);
    expect(texts("figcaption strong")).toEqual(["21:30 22 °C"]);
  });
});

type Terms = Aid["terms"];
const VALUES: Record<string, bigint> = { REPORTS: REPORTED.value, RECORD: RECORDED.value };

/** The contract in memory. It decides about each number from the terms, as the real one does. */
function fakeChain(over: (c: AidChain) => Partial<AidChain> = () => ({})) {
  const calls: string[] = [];
  let terms: Terms | undefined;
  let outcomes: Outcome[] = [];
  const unused = async () => Promise.reject(new Error("the bet doesn't need this"));
  const chain: AidChain = {
    oracle: "CORACLE",
    tokens: { USDC: "CUSDC", XLM: "CXLM" },
    ledgerTime: async () => 1_000,
    finalLabels: unused,
    fund: async () => void calls.push("fund"),
    prepare: unused,
    open: async (_kp, t) => {
      calls.push("open");
      terms = t;
      outcomes = t.parts.map(() => ({ tag: "Waiting", values: undefined }));
      return { id: 9n, tx: "t-open" };
    },
    pay: async () => {
      if (outcomes.every((o) => o.tag !== "Waiting"))
        throw new ContractCallError("pay", "NothingLeft");
      calls.push("pay");
      outcomes = terms!.parts.map(({ on, threshold }) => ({
        tag: VALUES[String(on[0]!.values)]! >= threshold ? "Paid" : "Returned",
        values: undefined,
      }));
      return { outcomes, tx: "t-pay" };
    },
    outcomes: async () => outcomes,
    received: unused,
    fee: unused,
    sleep: async () => {},
  };
  Object.assign(chain, over({ ...chain }));
  return { chain, calls, terms: () => terms! };
}
const play = async (over?: (c: AidChain) => Partial<AidChain>) => {
  const f = fakeChain(over);
  return { ...f, run: await runBothWays(f.chain, "CWITNESS", () => {}) };
};

describe("runBothWays", () => {
  it("has one contract ask the witness for both numbers and pay on the one that reaches the line", async () => {
    const { run, calls, terms } = await play();
    expect(run.error).toBeUndefined();
    expect(calls).toEqual(["fund", "fund", "open", "pay"]);
    expect(terms()).toMatchObject({
      oracle: "CWITNESS",
      token: "CXLM",
      series: "PAR_HIGH_TEMP_C",
      period: 20260415,
      cmp: { tag: "Gte" },
      scale: 1,
      parts: [
        { on: [{ tag: "Label", values: ["REPORTS"] }], threshold: 200n, amount: 100n * XLM },
        { on: [{ tag: "Label", values: ["RECORD"] }], threshold: 200n, amount: 100n * XLM },
      ],
      people: [run.bettor],
      fund: run.house,
      fallback_at: 4_600n,
    });
    expect(run.house).not.toBe(run.bettor);
    expect(run.decided).toEqual({ REPORTS: "Paid", RECORD: "Returned" });
    expect(run.steps.map((s) => [s.state, ...s.txs.map((t) => t.hash)])).toEqual([
      ["done"],
      ["done", "t-open"],
      ["done", "t-pay"],
    ]);
    expect(plain(betResult({ ...run, seconds: 21 }))).toBe(
      "Same day, same question: the bettor got 100 XLM on the airport’s reports and nothing on the official record, 21 seconds after your click.",
    );
  });

  it("pays nothing twice when the answer gets lost, and still says how it went", async () => {
    const { run, calls } = await play((c) => ({ pay: losing(c.pay) }));
    expect(run.error).toBeUndefined();
    expect(calls).toEqual(["fund", "fund", "open", "pay"]);
    expect(run.decided).toEqual({ REPORTS: "Paid", RECORD: "Returned" });
    expect(run.steps[2]!.txs).toEqual([]);
  });

  it("tries again for a number that another visitor got, and with a node that is behind", async () => {
    const beaten = new TransactionFailedError("open", "h-beaten", "FAILED");
    const { run } = await play((c) => ({
      open: later(beaten, c.open),
      pay: later(new ContractCallError("pay", "AidUnknown"), c.pay),
    }));
    expect(run.error).toBeUndefined();
    expect(run.steps[1]!.txs).toEqual([
      { label: "try 1 failed", hash: "h-beaten", lost: true },
      { label: "the bet", hash: "t-open" },
    ]);
  });

  it("says what stopped it", async () => {
    const { run } = await play(() => ({
      fund: async () => Promise.reject(new FriendbotError("GX")),
    }));
    expect(run.error).toContain("friendbot");
    expect(run.steps.map((s) => s.state)).toEqual(["failed", "todo", "todo"]);
    expect(betResult(run)).toBeUndefined();
    expect(betResult(newBetRun())).toBeUndefined();
  });
});

describe("ParisBet", () => {
  const deployment = deploymentOf({
    contracts: {
      aid: { id: "CAID", deploy_tx: "d" },
      witness: { id: "CWITNESS", deploy_tx: "w", workflow: "x@y", owner: "1" },
    },
  });
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

  it("shows what each number would pay, and where each comes from", () => {
    render(<ParisBet deployment={deployment}>words</ParisBet>);
    expect(plain(screen.getByRole("heading", { level: 2 }).textContent)).toBe(
      "Did Paris reach 20 °C on Apr 15, 2026?",
    );
    expect(texts(".way-by")).toEqual(["By the airport’s reports", "By the official record"]);
    expect(texts(".way-pays strong")).toEqual(["22 °C", "18.9 °C"]);
    expect(texts(".way .stamp")).toEqual(["Would pay 100 XLM", "Would pay nothing"]);
    // Nothing has its colour yet.
    expect(document.querySelectorAll(".way .stamp-void")).toHaveLength(2);
    const ways = within(screen.getByRole("list", { name: "One question, two answers" }));
    expect(ways.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([
      REPORTED.url,
      RECORDED.url,
    ]);
    expect(texts(".demo-trust")[0]).toContain(
      "This is a replay: both numbers went onto the oracle on Dec 31, 2026, and",
    );
    expect(texts(".demo-trust")[0]).toContain("only our keys vouch for them there (attested-only)");
  });

  it("settles the bet at one press, and says who got what", async () => {
    render(
      <ParisBet deployment={deployment} chainFor={() => fakeChain().chain}>
        words
      </ParisBet>,
    );
    press("Settle a test bet both ways");
    expect(screen.getByRole("button", { name: "Settling…" }).getAttribute("aria-disabled")).toBe(
      "true",
    );
    expect(texts(".run-status")[0]).toContain("Step 1 of 3: Make two test accounts");
    await waitFor(() => expect(texts(".run-status")[0]).toContain("went back to the house"));
    expect(texts(".way .stamp")).toEqual(["Paid 100 XLM", "Paid nothing"]);
    expect(texts(".way .stamp-no")).toEqual(["Paid 100 XLM"]);
    expect(texts(".run-note")).toEqual([
      "The explorer shows tenths of a degree: 220 and 189, against a line of 200.",
    ]);
    expect(screen.getByRole("link", { name: "the settlement" }).getAttribute("href")).toContain(
      "t-pay",
    );
    expect(screen.getByRole("button", { name: "Settle it again" })).toBeTruthy();
  });

  it("offers no run without the contracts, and still shows the evening", () => {
    render(<ParisBet deployment={deploymentOf()}>words</ParisBet>);
    expect(screen.queryByRole("button", { name: /Settle/ })).toBeNull();
    expect(texts(".way .stamp")).toEqual(["Would pay 100 XLM", "Would pay nothing"]);
    cleanup();
    render(<ParisBet>words</ParisBet>);
    expect(screen.getByText("words")).toBeTruthy();
    expect(screen.getByRole("slider")).toBeTruthy();
  });
});
