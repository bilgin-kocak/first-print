import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OracleAnswer, Side, State } from "@first-print/bindings/market";
import type { Policy, Resolution } from "@first-print/bindings/oracle";
import { settledOutcome } from "@first-print/chain/records";
import { Hero } from "../src/components/Hero";
import { flags } from "../src/components/Scale";
import { TryIt } from "../src/components/TryIt";
import {
  DEPLOYMENTS,
  FIXTURES,
  GDP,
  PAYEMS,
  PRICES,
  STORMS,
  type VintageRecord,
} from "../src/data";
import { JOBS, STORM } from "../src/figures";
import { Stamp } from "../src/components/ui";
import {
  askablePeriods,
  endOfDay,
  headline,
  holds,
  knownValues,
  opening,
  settledOn,
  verdict,
  verdictOf,
} from "../src/question";
import { live } from "./live";

const chain = vi.hoisted(() => ({
  readResolution:
    vi.fn<(d: unknown, series: string, period: number, policy: Policy) => Promise<Resolution>>(),
}));
vi.mock("../src/chain", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...chain,
}));

const ready = (value: bigint, label: string): Resolution => ({
  tag: "Ready",
  values: [value, label, 1793277000n],
});
const PENDING: Resolution = { tag: "Pending", values: undefined };

const rule = (name: string) =>
  within(screen.getByRole("group", { name: "Settlement rule" })).getByRole("button", {
    name: new RegExp(`^${name}`),
  });
const figure = (name: string) =>
  within(screen.getByRole("group", { name: "Figure" })).getByRole("button", { name });
const period = (name: string) =>
  within(screen.getByRole("group", { name: "Period" })).getByRole("button", { name });

beforeEach(() => {
  chain.readResolution.mockReset();
  chain.readResolution.mockImplementation(async (_d, _s, period, policy) => {
    if (policy.tag !== "Label") return period === 20263 ? ready(34n, "ADV") : ready(20n, "ADV");
    if (policy.values[0] === "SECOND")
      return period === 20263 ? ready(43n, "SECOND") : ready(16n, "SECOND");
    return period === 20263 ? PENDING : ready(21n, "THIRD");
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("question", () => {
  it("compares like the market contract, at the boundary too", () => {
    expect(holds(40n, "Gt", 40n)).toBe(false);
    expect(holds(40n, "Gte", 40n)).toBe(true);
    expect(holds(-3n, "Gt", 0n)).toBe(false);
  });

  it("never turns a missing answer into YES or NO", () => {
    expect(verdict(PENDING, "Gt", 0n)).toBe("WAIT");
    expect(verdict({ tag: "Unavailable", values: undefined }, "Gt", 0n)).toBe("VOID");
    expect(verdict(ready(43n, "SECOND"), "Gt", 40n)).toBe("YES");
  });

  it("reads how a market stands from its contract, like the scripts that wrote the deployment files", () => {
    const state = (tag: "Open" | "Void") => ({ tag, values: undefined }) as State;
    const resolved = (side: Side["tag"]) =>
      ({ tag: "Resolved", values: [{ tag: side, values: undefined }] }) as State;
    expect(
      [state("Open"), state("Void"), resolved("Yes"), resolved("No")].map((s) =>
        verdictOf({ state: s }),
      ),
    ).toEqual(["WAIT", "VOID", "YES", "NO"]);
    const settled = DEPLOYMENTS.flatMap((d) => d.markets.filter((m) => m.settle));
    expect(settled.length).toBeGreaterThan(0);
    for (const m of settled)
      expect(verdictOf({ state: JSON.parse(m.settle!.state) as State })).toBe(settledOutcome(m));
  });

  it("finds the figure a market settled on, and none where the oracle gave none", () => {
    const answered = (r: Resolution) => ({ tag: "Answered", values: [r] }) as OracleAnswer;
    expect(settledOn({ answer: answered(ready(43n, "SECOND")) })).toEqual([
      43n,
      "SECOND",
      1793277000n,
    ]);
    expect(settledOn({ answer: answered(PENDING) })).toBeUndefined();
    for (const tag of ["NotAsked", "Failed"] as const)
      expect(settledOn({ answer: { tag, values: undefined } })).toBeUndefined();
  });

  it("stamps an outcome with its own word and colour, or says that there is none yet", () => {
    const stamp = (s: ReturnType<typeof Stamp>) => {
      const { firstElementChild } = render(s).container;
      return [firstElementChild!.textContent, firstElementChild!.className.trim()];
    };
    expect(stamp(<Stamp is="NO" />)).toEqual(["NO", "stamp stamp-no"]);
    expect(stamp(<Stamp is="WAIT">OPEN</Stamp>)).toEqual(["OPEN", "stamp stamp-wait"]);
    expect(stamp(<Stamp />)).toEqual(["…", "stamp"]);
    expect(stamp(<Stamp failed />)).toEqual(["?", "stamp"]);
  });

  it("includes the whole chosen day in an as-of date", () => {
    expect(endOfDay("2026-11-25")).toBe(1795651199n);
  });

  it("reads quarters and values from the deployment, never from the page", () => {
    expect(askablePeriods(live, GDP)[0]).toBe(20263);
    expect(askablePeriods(live, PAYEMS)).toEqual([202506]);
    expect(knownValues(live, GDP, 20261).map((k) => k.value)).toEqual([20, 16, 21]);
    expect(knownValues(live, PAYEMS, 202506).map((k) => k.value)).toEqual([147, 14, -13, -20]);
    expect(knownValues({ ...live, vintages: [] }, GDP, 20261)).toEqual([]);
  });

  it("doesn't offer a version that was thrown out after a challenge", () => {
    const thrownOut = (match: (v: VintageRecord) => boolean) => ({
      ...live,
      vintages: live.vintages.map((v) => (match(v) ? { ...v, voided_tx: "f".repeat(64) } : v)),
    });
    expect(
      knownValues(
        thrownOut((v) => v.label === "ADV"),
        GDP,
        20261,
      ).map((k) => k.value),
    ).toEqual([16, 21]);
    expect(
      askablePeriods(
        thrownOut((v) => v.period === 20263),
        GDP,
      )[0],
    ).toBe(20262);
  });

  it("opens on the roundest threshold between the versions, compared so that the answer changes most often", () => {
    const asked = (...values: number[]) => {
      const { cmp, threshold } = opening(values);
      return `${cmp} ${threshold}`;
    };
    expect(asked(34, 43)).toBe("Gt 40");
    expect(asked(147, 14, -13, -20)).toBe("Gt 0");
    expect(asked(51, 53, 50)).toBe("Gt 50");
    expect(asked(920, 932)).toBe("Gt 920");
    // "Above 2.0%" would be NO, NO, YES. "At least 2.0%" is YES, NO, YES.
    expect(asked(20, 16, 21)).toBe("Gte 20");
    // Nothing to split: a round number below the only answer.
    expect(asked(21, 21)).toBe("Gt 20");
    expect(asked(38)).toBe("Gt 30");
    expect(opening([5]).threshold).toBe(0);
  });

  it("writes a jobs threshold as a number of jobs", () => {
    expect([0, 100, -50].map(JOBS.threshold)).toEqual(["0", "100,000", "−50,000"]);
  });
});

describe("Hero", () => {
  it("opens with the two official answers and the transactions behind them", () => {
    render(<Hero deployments={DEPLOYMENTS} />);
    const fork = screen.getByRole("group", { name: "One question, two official answers" });
    expect(within(fork).getByText("3.4%").nextElementSibling?.textContent).toBe("NO");
    expect(within(fork).getByText("4.3%").nextElementSibling?.textContent).toBe("YES");
    const demo = DEPLOYMENTS.find((d) => d.kind === "demo")!;
    for (const side of headline())
      expect(demo.markets.map((m) => m.settle?.tx)).toContain(side.settleTx);
  });

  it("stands the lower figure left of the question's threshold and the higher one right of it", () => {
    const { container } = render(<Hero deployments={DEPLOYMENTS} />);
    expect(container.querySelector(".fork-question")!.textContent).toBe(
      "Was Q3 2026 real GDP growth above 4.0%?",
    );
    expect(container.querySelector(".prints-line")!.textContent).toBe("4.0%");
    expect([...container.querySelectorAll(".print")].map((p) => p.className)).toEqual([
      "print print-no",
      "print print-yes",
    ]);
    expect([...container.querySelectorAll(".print-value")].map((p) => p.textContent)).toEqual([
      "3.4%",
      "4.3%",
    ]);
  });

  it("says how often the version decides and how much already names one, each with a link to its story", () => {
    const { container } = render(<Hero deployments={[]} />);
    const stakes = [...container.querySelectorAll<HTMLElement>(".stakes li")];
    expect(stakes.map((li) => li.textContent)).toEqual([
      "30 of 44 US jobs reports were followed by a figure that changes an answer Kalshi had already paid.",
      "$3.8 billion was traded on Polymarket events of the past year whose rules say if a later correction counts. They pay out on chain.",
      "$2.19 trillion of US inflation-protected bonds say which version they pay on, in a sentence of their terms.",
    ]);
    expect(stakes.map((li) => within(li).getByRole("link").getAttribute("href"))).toEqual([
      "#often",
      "#rules",
      "#rules",
    ]);
  });

  it("says on the first screen that this is a testnet, and that its two markets are our own tests", () => {
    render(<Hero deployments={DEPLOYMENTS} />);
    expect(screen.getByText(/Runs on Stellar testnet/)).toBeTruthy();
    expect(
      screen.getAllByRole("link", { name: /market settled/i }).map((a) => a.textContent),
    ).toEqual(["Test market settled NO", "Test market settled YES"]);
  });

  it("answers why a price feed won't do, and gives the command that checks a figure from public data", () => {
    render(<Hero deployments={DEPLOYMENTS} />);
    const feed = screen.getByText("Why not a price feed?").parentElement!;
    expect(feed.textContent).toContain("doesn’t say which estimate that is");
    expect(within(feed).getByRole("link").getAttribute("href")).toBe("#feed");
    const check = screen.getByText("Check it yourself,").parentElement!;
    expect(within(check).getByText("pnpm fp verify 2026-11-25")).toBeTruthy();
    expect(
      within(check)
        .getAllByRole("link")
        .map((a) => a.getAttribute("href")),
    ).toEqual([
      "#timeline",
      "https://github.com/bilgin-kocak/first-print/actions/workflows/ci.yml",
    ]);
  });

  it("names what else settled, with the amounts the run recorded, and says whose copy of the other contract that was", () => {
    render(<Hero deployments={DEPLOYMENTS} />);
    const also = screen.getByText("Also settled on testnet:").parentElement!;
    const [first, second] = DEPLOYMENTS.find((d) => d.kind === "demo")!.notes!.map(
      (n) => Number(n.pay!.amount) / 1e7,
    );
    expect(also.textContent).toContain(`paid ${first} and ${second} XLM`);
    expect(also.textContent).toContain(`the ${second! - first!} XLM between them`);
    expect(also.textContent).toContain("our own copy of another author’s market");
    expect(
      within(also)
        .getAllByRole("link")
        .map((a) => a.getAttribute("href")),
    ).toEqual(["#note", "#swap", "#outside"]);
  });

  it("leaves that out when one of them didn't settle", () => {
    const demo = DEPLOYMENTS.find((d) => d.kind === "demo")!;
    render(<Hero deployments={[{ ...demo, swaps: [] }]} />);
    expect(screen.queryByText("Also settled on testnet:")).toBeNull();
  });

  it("claims no settlement when the build has no demo run", () => {
    render(<Hero deployments={[]} />);
    expect(screen.queryByText(/settled/)).toBeNull();
    expect(screen.getByText("4.3%")).toBeTruthy();
  });
});

describe("the labels on the scale", () => {
  it("stand higher the further left, so no stem crosses a neighbour's label", () => {
    expect(flags([0.2, 0.25, 0.4, 0.9])).toEqual({ spacing: "crowded", tiers: [2, 1, 0, 0] });
    expect(flags([0.34, 0.66])).toEqual({ spacing: "close", tiers: [1, 0] });
    expect(flags([0.1, 0.9])).toEqual({ spacing: "", tiers: [0, 0] });
    expect(flags([0.5])).toEqual({ spacing: "", tiers: [0] });
  });
});

describe("TryIt", () => {
  it("asks the oracle under four rules and shows the split", async () => {
    render(<TryIt deployment={live} />);
    await waitFor(() => expect(rule("First print").textContent).toContain("NO"));
    expect(rule("Second estimate").textContent).toContain("YES");
    expect(rule("Third estimate").textContent).toContain("WAIT");
    expect(screen.getByRole("status").textContent).toMatch(/opposite outcomes/);
    expect(chain.readResolution).toHaveBeenCalledTimes(4);
    expect(chain.readResolution).toHaveBeenCalledWith(live, "US_REAL_GDP_SAAR", 20263, {
      tag: "Label",
      values: ["SECOND"],
    });
    expect(
      screen.getByText(/resolve\(US_REAL_GDP_SAAR, 20263, FirstPrint\)/).textContent,
    ).toContain("Ready(34, ADV, 1793277000)");
  });

  it("recomputes the outcome when the threshold moves, without asking again", async () => {
    render(<TryIt deployment={live} />);
    await waitFor(() => expect(rule("First print").textContent).toContain("NO"));
    fireEvent.change(screen.getByRole("slider", { name: "Threshold" }), {
      target: { value: "33" },
    });
    expect(rule("First print").textContent).toContain("YES");
    expect(screen.getByTestId("question").textContent).toBe(
      "Was Q3 2026 real GDP growth above 3.3%?",
    );
    expect(screen.getByRole("status").textContent).toMatch(/same outcome at this threshold/);
    expect(chain.readResolution).toHaveBeenCalledTimes(4);
  });

  it("asks Q1 2026 at the threshold that flips the answer twice", async () => {
    render(<TryIt deployment={live} />);
    fireEvent.click(period("Q1 2026"));
    expect(screen.getByTestId("question").textContent).toBe(
      "Was Q1 2026 real GDP growth at least 2.0%?",
    );
    await waitFor(() => expect(rule("Third estimate").textContent).toContain("YES"));
    expect(rule("First print").textContent).toContain("YES");
    expect(rule("Second estimate").textContent).toContain("NO");
  });

  it("asks about jobs too: the first report and the latest one disagree on whether there was any growth", async () => {
    const values: Record<string, bigint> = { REV1: 14n, REV2: -13n, BENCH: -20n };
    chain.readResolution.mockImplementation(async (_d, series, _p, policy) => {
      if (series !== "US_PAYEMS_CHG") return PENDING;
      return policy.tag === "Label"
        ? ready(values[policy.values[0]]!, policy.values[0])
        : ready(147n, "FIRST");
    });
    render(<TryIt deployment={live} />);
    fireEvent.click(figure("Jobs"));
    expect(screen.getByTestId("question").textContent).toBe(
      "Was US job growth in June 2025 above 0?",
    );
    expect(screen.queryByRole("group", { name: "Period" })).toBeNull();
    await waitFor(() => expect(rule("First print").textContent).toContain("YES"));
    expect(rule("First print").textContent).toContain("+147K");
    expect(rule("First revision").textContent).toContain("YES");
    expect(rule("Second revision").textContent).toContain("NO");
    expect(rule("Benchmark revision").textContent).toContain("NO");
    expect(chain.readResolution).toHaveBeenCalledWith(live, "US_PAYEMS_CHG", 202506, {
      tag: "Label",
      values: ["BENCH"],
    });
    expect(screen.getByText(/BLS posts no hash/).textContent).toContain(
      "Jobs figures are attested-only.",
    );
    expect(screen.getByText(/147 means \+147K/).textContent).toContain("BLS released it");
    expect(screen.getByText(/“Was US job growth in June 2025 above 0\?”/)).toBeTruthy();
  });

  it("asks about inflation from the same documents: the third estimate takes the YES back", async () => {
    const prices = FIXTURES.filter((f) => f.prices?.ok && f.extraction.period! >= 20254).map(
      (f) =>
        ({
          series: PRICES.id,
          period: f.extraction.period!,
          label: f.extraction.label!,
          value: f.prices!.value!,
          released_at: 1,
        }) as VintageRecord,
    );
    chain.readResolution.mockImplementation(async (_d, series, quarter, policy) => {
      const label = policy.tag === "Label" ? policy.values[0] : "ADV";
      const v = prices.find(
        (x) => series === x.series && quarter === x.period && label === x.label,
      );
      return v ? ready(BigInt(v.value), label) : PENDING;
    });
    render(
      <TryIt
        deployment={{
          ...live,
          vintages: [...live.vintages.filter((v) => v.series !== PRICES.id), ...prices],
        }}
      />,
    );
    // Its newest quarter whose versions differ: the two estimates for Q3 2026 agree.
    fireEvent.click(figure("Inflation"));
    expect(screen.getByTestId("question").textContent).toBe(
      "Was Q2 2026 PCE inflation above 5.0%?",
    );
    expect(period("Q2 2026").getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => expect(rule("First print").textContent).toContain("YES"));
    expect(rule("First print").textContent).toContain("5.1%");
    expect(rule("Second estimate").textContent).toContain("YES");
    expect(rule("Third estimate").textContent).toContain("NO");
    expect(screen.getByText(/one government hash backs both figures/)).toBeTruthy();
  });

  it("asks about a hurricane as well: the bulletin and the final report stand on either side of a bond's limit", async () => {
    chain.readResolution.mockImplementation(async (_d, series, _p, policy) => {
      if (series !== STORMS.id) return PENDING;
      return policy.tag === "Label" ? ready(932n, "REPORT") : ready(920n, "UPDATE");
    });
    render(<TryIt deployment={live} />);
    fireEvent.click(figure("Hurricanes"));
    expect(screen.getByTestId("question").textContent).toBe(
      "Was Hurricane Patricia’s pressure at landfall above 920 mb?",
    );
    await waitFor(() => expect(rule("First print").textContent).toContain("NO"));
    expect(rule("First print").textContent).toContain("Landfall bulletin, 920\u00a0mb");
    expect(rule("Final report").textContent).toContain("YES");
    expect(chain.readResolution).toHaveBeenCalledWith(live, "NHC_LANDFALL_MB", 2015220, {
      tag: "Label",
      values: ["REPORT"],
    });
    expect(screen.getByText(/The center posts no hash/).textContent).toContain("attested-only");
    // Its report gives a date without an hour (PLAN C34).
    expect(screen.getByText(/920 means 920 mb/).textContent).toBe(
      "920 means 920 mb. The US National Hurricane Center released it on Oct 29, 2026.",
    );
  });

  it("goes back to a GDP question from a jobs one, and drops the attested-only note", async () => {
    render(<TryIt deployment={live} />);
    fireEvent.click(figure("Jobs"));
    expect(screen.getByText(/BLS posts no hash/)).toBeTruthy();
    fireEvent.click(figure("GDP growth"));
    expect(screen.getByTestId("question").textContent).toBe(
      "Was Q3 2026 real GDP growth above 4.0%?",
    );
    expect(screen.queryByText(/BLS posts no hash/)).toBeNull();
    await waitFor(() => expect(rule("First print").textContent).toContain("NO"));
  });

  it("starts every period on its own question, whatever the visitor changed in the last one", () => {
    render(<TryIt deployment={live} />);
    fireEvent.change(screen.getByRole("slider", { name: "Threshold" }), {
      target: { value: "33" },
    });
    fireEvent.click(screen.getByRole("button", { name: "above" }));
    expect(screen.getByTestId("question").textContent).toBe(
      "Was Q3 2026 real GDP growth at least 3.3%?",
    );
    fireEvent.click(period("Q2 2026"));
    expect(screen.getByTestId("question").textContent).toBe(
      "Was Q2 2026 real GDP growth above 2.0%?",
    );
  });

  it("asks what a link on the page names", () => {
    const { rerender } = render(<TryIt deployment={live} />);
    rerender(<TryIt deployment={live} asked={{ figure: STORM, period: 2015220 }} />);
    expect(figure("Hurricanes").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("question").textContent).toBe(
      "Was Hurricane Patricia’s pressure at landfall above 920 mb?",
    );
  });

  it("starts the question over when the same link is clicked again", () => {
    const click = () => <TryIt deployment={live} asked={{ figure: STORM, period: 2015220 }} />;
    const { rerender } = render(click());
    fireEvent.click(screen.getByRole("button", { name: "above" }));
    expect(screen.getByTestId("question").textContent).toBe(
      "Was Hurricane Patricia’s pressure at landfall at least 920 mb?",
    );
    rerender(click());
    expect(screen.getByTestId("question").textContent).toBe(
      "Was Hurricane Patricia’s pressure at landfall above 920 mb?",
    );
  });

  describe("as of a date", () => {
    const type = (value: string) =>
      fireEvent.change(screen.getByLabelText(/As of the end of/), { target: { value } });
    const asked = () =>
      chain.readResolution.mock.calls
        .filter(([, , , p]) => p.tag === "AsOf")
        .map(([, , , p]) => p.values![0]);

    it("asks for the dated rule alone when the date changes, and not for a year that is half typed", async () => {
      render(<TryIt deployment={live} />);
      fireEvent.click(rule("As of a date"));
      await waitFor(() => expect(rule("As of a date").textContent).toContain("NO"));
      for (const value of ["0002-12-01", "0020-12-01", "0202-12-01", "2026-12-01"]) type(value);
      await waitFor(() => expect(rule("As of a date").textContent).toContain("NO"));
      expect(asked()).toEqual([endOfDay("2026-11-12"), endOfDay("2026-12-01")]);
      expect(chain.readResolution).toHaveBeenCalledTimes(5);
    });

    it("says that a version must have reached the oracle, and when the answer comes", () => {
      render(<TryIt deployment={live} />);
      fireEvent.click(rule("As of a date"));
      type("2026-12-23");
      expect(
        within(rule("As of a date")).getByText(
          "The latest version on the oracle that was out by Dec 23, 2026",
        ),
      ).toBeTruthy();
      expect(
        screen.getByText(/^The oracle gives this answer 2 days later, after Dec 25, 2026, so that/),
      ).toBeTruthy();
    });

    it("shows the date it asked for again when the visitor leaves one that has no answer", () => {
      render(<TryIt deployment={live} />);
      fireEvent.click(rule("As of a date"));
      const date = screen.getByLabelText<HTMLInputElement>(/As of the end of/);
      for (const value of ["2026-10-01", "", "20265-01-01"]) {
        type(value);
        fireEvent.blur(date);
        expect(date.value).toBe("2026-11-12");
      }
      expect(asked()).toEqual([endOfDay("2026-11-12")]);
    });

    it("doesn't call it a missing version while that rule waits", async () => {
      chain.readResolution.mockResolvedValue(PENDING);
      render(<TryIt deployment={live} />);
      await waitFor(() =>
        expect(within(rule("As of a date")).getByText("No answer yet")).toBeTruthy(),
      );
      expect(within(rule("First print")).getByText("No final version yet")).toBeTruthy();
      expect(screen.getByRole("status").textContent).toBe("Nothing is final for this period yet.");
    });
  });

  it("gives no slider advice when no threshold can split the versions", async () => {
    const answers = (second: Resolution) =>
      chain.readResolution.mockImplementation(async (_d, _s, _p, policy) =>
        policy.tag !== "Label"
          ? ready(34n, "ADV")
          : policy.values[0] === "SECOND"
            ? second
            : PENDING,
      );
    const cases = [
      [
        ready(43n, "SECOND"),
        "Every final version gives the same outcome at this threshold. Move the slider between two of them to split it.",
      ],
      [
        ready(34n, "SECOND"),
        "The final versions all give the same figure, so no threshold splits them.",
      ],
      [
        PENDING,
        "Only one version is final so far, so every rule that has an answer gives the same outcome.",
      ],
    ] as const;
    for (const [second, text] of cases) {
      answers(second);
      render(<TryIt deployment={live} />);
      fireEvent.change(screen.getByRole("slider", { name: "Threshold" }), {
        target: { value: "50" },
      });
      await waitFor(() => expect(screen.getByRole("status").textContent).toBe(text));
      cleanup();
    }
  });

  it("gives a cancelled version no outcome", async () => {
    chain.readResolution.mockImplementation(async (_d, _s, _p, policy) =>
      policy.tag === "Label" && policy.values[0] === "SECOND"
        ? { tag: "Unavailable", values: undefined }
        : ready(34n, "ADV"),
    );
    render(<TryIt deployment={live} />);
    await waitFor(() => expect(rule("Second estimate").textContent).toContain("VOID"));
    expect(within(rule("Second estimate")).getByText("This version was cancelled")).toBeTruthy();
  });

  it("shows a failed read as a failure, not as an answer", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    chain.readResolution.mockRejectedValue(new Error("rpc down"));
    render(<TryIt deployment={live} />);
    await waitFor(() =>
      expect(rule("First print").textContent).toContain("Couldn’t be read just now"),
    );
    expect(rule("First print").textContent).not.toMatch(/YES|NO\b/);
    expect(screen.getByText("Couldn’t be read: the network gave no clear answer")).toBeTruthy();
    expect(screen.queryByText(/rpc down/)).toBeNull();
    expect(screen.getByRole("status").textContent).toMatch(/couldn’t be read/);
  });

  it("says so when the build has no oracle", () => {
    render(<TryIt />);
    expect(screen.getByText("No oracle in this build.")).toBeTruthy();
  });
});
