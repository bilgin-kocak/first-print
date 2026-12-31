import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Market } from "@first-print/bindings/market";
import type { PeriodState, Resolution, Vintage } from "@first-print/bindings/oracle";
import { App } from "../src/App";
import { More } from "../src/More";
import { Markets } from "../src/components/Markets";
import { Timeline } from "../src/components/Timeline";
import { VersionCard } from "../src/components/VersionCard";
import { TamperPanel } from "../src/components/TamperPanel";
import { sha256Hex } from "../src/hash";
import { flipOneByte } from "../src/tamper";
import { versionRows, type VersionRow } from "../src/versions";
import { deploymentOf, vintage } from "./builders";
import { fixturePdf, mockFetch, openFold, posting, postingRoutes } from "./helpers";

const chain = vi.hoisted(() => ({
  readPeriod: vi.fn<(...args: unknown[]) => Promise<PeriodState>>(),
  readMarket: vi.fn<() => Promise<Market>>(),
  readResolution: vi.fn(async (): Promise<Resolution> => ({ tag: "Pending", values: undefined })),
}));
vi.mock("../src/chain", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...chain,
}));

const horizon = vi.hoisted(() => ({ latestPostings: vi.fn(async (): Promise<unknown[]> => []) }));
vi.mock("../src/horizon", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...horizon,
}));

const FINAL = { tag: "Final", values: undefined } as const;

function attested(label: string, value: bigint): Vintage {
  const v = vintage(label, value, "00".repeat(32), FINAL);
  return {
    ...v,
    input: {
      ...v.input,
      anchor: { ...v.input.anchor, ledger: 0, tier: { tag: "AttestedOnly", values: undefined } },
    },
  };
}

const adv = posting("43eb3ff0");
const second = posting("1380dc13");

const deployment = deploymentOf({
  contracts: { market: { id: "CMARKET", deploy_tx: "d2" } },
  vintages: [
    {
      series: "US_REAL_GDP_SAAR",
      period: 20263,
      label: "ADV",
      attempt: 0,
      value: "34",
      released_at: 1793277000,
      doc_sha256: adv.memo_hex,
      tier: "GovAnchored",
      commerce_tx: adv.tx_hash,
      propose_tx: "a".repeat(64),
    },
    {
      series: "US_REAL_GDP_SAAR",
      period: 20263,
      label: "SECOND",
      attempt: 0,
      value: "43",
      released_at: 1795613400,
      doc_sha256: second.memo_hex,
      tier: "GovAnchored",
      commerce_tx: second.tx_hash,
      propose_tx: "b".repeat(64),
    },
  ],
  markets: [
    {
      name: "A-first-print",
      id: 0,
      question: "Was Q3 2026 real GDP growth above 4.0%? (first print)",
      series: "US_REAL_GDP_SAAR",
      period: 20263,
      policy: "FirstPrint",
      cmp: "Gt",
      threshold: "40",
      betting_closes_at: 1797800033,
      resolve_by: 1797803513,
      create_tx: "c".repeat(64),
      bets: [
        { role: "bettor-yes", side: "Yes", amount: "500000000", tx: "d".repeat(64) },
        { role: "bettor-no", side: "No", amount: "500000000", tx: "e".repeat(64) },
      ],
      settle: {
        state: '{"tag":"Resolved","values":[{"tag":"No"}]}',
        answer: "",
        tx: "f".repeat(64),
      },
      claims: [{ role: "bettor-no", amount: "1000000000", tx: "9".repeat(64) }],
    },
  ],
  demo_steps: [
    {
      step: "4b",
      what: "Re-propose Q3 ADV as 4.1%",
      outcome: "rejected by the contract: LabelExists",
    },
  ],
});

beforeEach(() => {
  chain.readPeriod.mockImplementation(async (...args: unknown[]) => ({
    skipped: [],
    vintages:
      args[2] === 20263
        ? [
            vintage("ADV", 34n, adv.tx_hash, FINAL),
            vintage(
              "SECOND",
              43n,
              second.tx_hash,
              { tag: "Proposed", values: undefined },
              10n ** 12n,
            ),
          ]
        : args[1] === "US_PAYEMS_CHG" && args[2] === 202506
          ? [attested("FIRST", 147n), attested("REV1", 14n)]
          : [],
  }));
  chain.readMarket.mockResolvedValue({
    answer: { tag: "Answered", values: [{ tag: "Ready", values: [34n, "ADV", 1793277000n] }] },
    creator: "G",
    no_pool: 500000000n,
    yes_pool: 500000000n,
    settled_at: 1n,
    state: { tag: "Resolved", values: [{ tag: "No", values: undefined }] },
    terms: {} as Market["terms"],
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("VersionCard", () => {
  it("shows the value, the release and a working browser verification", async () => {
    const row = versionRows(20263)[1]!;
    mockFetch(...postingRoutes("gdp3q26-2nd.pdf", fixturePdf("gdp3q26-2nd.pdf"), second));
    render(<VersionCard row={row} now={0n} />);
    expect(screen.getByText("4.3%")).toBeTruthy();
    expect(screen.getByText("BEA 26–50")).toBeTruthy();
    expect(screen.getByText("PCE prices").nextElementSibling?.textContent).toBe(
      "2.1%, in the same document",
    );
    fireEvent.click(screen.getByRole("button", { name: "Verify in your browser" }));
    await screen.findByText("Matches the Commerce Department’s posting");
    expect(screen.getAllByRole("img", { name: "passed" })).toHaveLength(3);
    expect(screen.getAllByText(second.memo_hex)).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Verify again" })).toBeTruthy();
  });

  it("has a button that a phone shows instead of the facts", () => {
    const { container } = render(<VersionCard row={versionRows(20263)[1]!} now={0n} />);
    const facts = container.querySelector("dl")!;
    const press = (name: string) => {
      const button = screen.getByRole("button", { name });
      const before = [button.getAttribute("aria-expanded"), facts.classList.contains("is-open")];
      fireEvent.click(button);
      return before;
    };
    expect(press("Report, hash and transactions")).toEqual(["false", false]);
    expect(press("Hide the details")).toEqual(["true", true]);
    expect(facts.classList.contains("is-open")).toBe(false);
  });

  it("doesn't call a check that couldn't finish a mismatch", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const file = "gdp3q26-2nd.pdf";
    mockFetch((u) =>
      u.endsWith(`pdf/${file}`) ? new Response(fixturePdf(file).slice().buffer) : undefined,
    );
    const { container } = render(<VersionCard row={versionRows(20263)[1]!} now={0n} />);
    fireEvent.click(screen.getByRole("button", { name: "Verify in your browser" }));
    await screen.findByText("Not verified: the check couldn’t finish");
    expect(screen.getByText("Commerce posting").nextElementSibling?.textContent).toBe(
      "couldn’t be read: Horizon has no record of that transaction",
    );
    expect(screen.queryByText(/match/i)).toBeNull();
    expect(container.textContent).not.toMatch(/https?:/);
  });

  it("says so when the PDF can't be loaded, and verifies it at the next try", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const file = "gdp3q26-2nd.pdf";
    let answers = 0;
    mockFetch(
      (u) =>
        u.endsWith(`pdf/${file}`) && ++answers === 1
          ? new Response("", { status: 503 })
          : undefined,
      ...postingRoutes(file, fixturePdf(file), second),
    );
    render(<VersionCard row={versionRows(20263)[1]!} now={0n} />);
    fireEvent.click(screen.getByRole("button", { name: "Verify in your browser" }));
    await screen.findByText("Not verified: the PDF couldn’t be read. Try again.");
    fireEvent.click(screen.getByRole("button", { name: "Verify again" }));
    expect(screen.getByRole("button", { name: "Verifying…" }).getAttribute("aria-disabled")).toBe(
      "true",
    );
    expect(screen.queryByText(/^Not verified/)).toBeNull();
    await screen.findByText("Matches the Commerce Department’s posting");
  });

  it("calls a changed file a mismatch", async () => {
    const file = "gdp3q26-2nd.pdf";
    mockFetch(...postingRoutes(file, flipOneByte(fixturePdf(file)), second));
    render(<VersionCard row={versionRows(20263)[1]!} now={0n} />);
    fireEvent.click(screen.getByRole("button", { name: "Verify in your browser" }));
    await screen.findByText("Doesn’t match the Commerce Department’s posting");
    expect(screen.getByRole("img", { name: "failed" })).toBeTruthy();
  });

  it("says that BEA has published an estimate and what the oracle still waits for", () => {
    render(<VersionCard row={versionRows(20263)[2]!} now={0n} />);
    expect(screen.getByText("4.3%")).toBeTruthy();
    expect(screen.getByText("No Commerce hash yet")).toBeTruthy();
    expect(
      screen.getByText(
        "BEA published this on Dec 23, 2026. The oracle doesn’t have it, because the Commerce Department hasn’t posted the report’s hash.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "What if none comes?" }).getAttribute("href")).toBe(
      "#limits",
    );
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says an estimate has no matched Commerce hash when it doesn't know whether BEA has released it", () => {
    render(<VersionCard row={versionRows(20264)[0]!} now={0n} />);
    expect(screen.getByText("Not yet")).toBeTruthy();
    expect(screen.getByText(/No Commerce posting has been matched to this estimate/)).toBeTruthy();
  });

  it("promises no hash for a release from before Commerce's first posting", () => {
    render(<VersionCard row={versionRows(20252)[0]!} now={0n} />);
    expect(screen.getByText("3.0%")).toBeTruthy();
    expect(screen.getByText("No Commerce hash")).toBeTruthy();
    expect(
      screen.getByText(
        /^BEA published this on Jul 30, 2025, before the Commerce Department began posting hashes\. There is none/,
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/until Commerce posts|yet/i)).toBeNull();
  });

  describe("with an oracle that has moved on since the build", () => {
    const now = 1_798_300_000n;
    const third = versionRows(20263)[2]!;
    const proposed = { tag: "Proposed", values: undefined } as const;
    const card = (row: VersionRow, records: Vintage[] | undefined, why?: string) => {
      const chain = why
        ? ({ state: "failed", why } as const)
        : records
          ? ({ state: "ok", value: records } as const)
          : ({ state: "loading" } as const);
      return render(<VersionCard row={row} deployment={deployment} now={now} chain={chain} />)
        .container;
    };

    it.each([
      ["Proposed", proposed, now + 3_000n, "Open to challenge for another 50 minutes."],
      ["Proposed", proposed, now + 25n, "Open to challenge for another 25 seconds."],
      // The contract says when it is final, not the visitor's clock.
      ["Proposed", proposed, now - 90n, "Final any moment now."],
      [
        "Disputed",
        { tag: "Disputed", values: undefined } as const,
        now + 3_000n,
        "Someone challenged it. Until that is decided, it settles nothing.",
      ],
      ["On the oracle for good", FINAL, now - 1n, undefined],
    ])("shows a version that only the oracle knows: %s", (text, status, finalizesAt, note) => {
      const tx = "ab".repeat(32);
      const el = card(third, [vintage("THIRD", 43n, tx, status, finalizesAt)]);
      expect(screen.getByText("4.3%")).toBeTruthy();
      expect(screen.getByText(text)).toBeTruthy();
      if (note) expect(screen.getByText(note)).toBeTruthy();
      expect(
        screen.getByText("Posted").nextElementSibling?.querySelector("a")?.getAttribute("href"),
      ).toContain(tx);
      expect(screen.getByText(/^This page has no copy of the document\./).textContent).toContain(
        "pnpm fp verify 1970-01-01",
      );
      expect(el.textContent).not.toMatch(/differs|doesn’t have it|No Commerce/);
      expect(el.querySelector("canvas")).toBeTruthy();
    });

    it("doesn't claim to know what an oracle holds that can't be read", () => {
      for (const [why, text] of [
        ["rpc down", "Oracle unreachable"],
        [undefined, "Reading the oracle"],
      ] as const) {
        const el = card(third, undefined, why);
        expect(screen.getByText(text)).toBeTruthy();
        expect(screen.getByText("BEA published this on Dec 23, 2026.")).toBeTruthy();
        expect(el.textContent).not.toMatch(/doesn’t have it/);
        cleanup();
      }
    });

    it("doesn't wait for a hash that has come, when the record of it was thrown out", () => {
      const el = card(third, [
        vintage("THIRD", 99n, "ab".repeat(32), { tag: "Voided", values: undefined }),
      ]);
      expect(screen.getByText("BEA published this on Dec 23, 2026.")).toBeTruthy();
      expect(screen.getByText("The oracle holds no value for this version now.")).toBeTruthy();
      expect(el.textContent).not.toMatch(/doesn’t have it/);
    });

    it("shows a version that was recorded after this copy of the page's documents", () => {
      const record = { ...deployment.vintages[0]!, period: 20263, label: "THIRD", value: "43" };
      card({ ...third, records: [record] }, [vintage("THIRD", 43n, record.commerce_tx!, FINAL)]);
      expect(screen.getByText("On the oracle for good")).toBeTruthy();
      expect(screen.getByText(/^This page has no copy of the document\./)).toBeTruthy();
    });

    it("says that a record was thrown out, and keeps what BEA's document says", () => {
      const q2 = versionRows(20262, deployment)[0]!;
      const record = { ...deployment.vintages[0]!, period: 20262, value: "99" };
      const voided = vintage("ADV", 99n, adv.tx_hash, { tag: "Voided", values: undefined });
      card({ ...q2, records: [record] }, [voided]);
      expect(screen.getByText("Voided after a challenge")).toBeTruthy();
      expect(screen.getByText("The oracle holds no value for this version now.")).toBeTruthy();
      expect(screen.getByText("1.5%")).toBeTruthy();
      expect(screen.getByText("Attempt 0: 9.9%, voided after a challenge")).toBeTruthy();
      cleanup();

      // Proposed again, with the right figure this time.
      card({ ...q2, records: [record] }, [
        voided,
        { ...vintage("ADV", 15n, adv.tx_hash, FINAL), attempt: 1 },
      ]);
      expect(screen.getByText("On the oracle for good")).toBeTruthy();
      expect(screen.getByText("Attempt 0: 9.9%, voided after a challenge")).toBeTruthy();
    });

    it("still shows an anchor that isn't the posting this build knows", () => {
      card(versionRows(20263, deployment)[1]!, [vintage("SECOND", 43n, "cd".repeat(32), proposed)]);
      expect(screen.getByText(/differs/)).toBeTruthy();
    });
  });
});

describe("the pages", () => {
  it("combine fixtures, the deployment file and on-chain status", async () => {
    render(<App deployments={[deployment]} />);
    const advCard = screen.getByRole("article", { name: "Advance estimate, Q3 2026" });
    const secondCard = screen.getByRole("article", { name: "Second estimate, Q3 2026" });
    await within(advCard).findByText("On the oracle for good");
    await within(secondCard).findByText("Proposed");
    expect(
      within(screen.getByRole("article", { name: "Third estimate, Q3 2026" })).getByText(
        "No Commerce hash yet",
      ),
    ).toBeTruthy();
    expect(chain.readPeriod).toHaveBeenCalledWith(deployment, "US_REAL_GDP_SAAR", 20263);
    expect(screen.getByText("rejected by the contract: LabelExists")).toBeTruthy();
    cleanup();

    render(<More deployments={[deployment]} />);
    const market = screen.getByRole("article", { name: "market 0" });
    await within(market).findByText("The oracle answered ADV 3.4%, so NO won.");
    expect(within(market).getByText("NO")).toBeTruthy();
    expect(within(market).getByText("First print")).toBeTruthy();
    expect(
      within(market).getByText("bettor-no claimed 100 XLM").closest("a")?.getAttribute("href"),
    ).toBe(`https://stellar.expert/explorer/testnet/tx/${"9".repeat(64)}`);
  });

  it("says why a market is void: a cancelled estimate, none in time, no answer, or nobody on the winning side", async () => {
    const answered = (r: Resolution): Market["answer"] => ({ tag: "Answered", values: [r] });
    const outcomes: Array<[Market["answer"], string]> = [
      [answered({ tag: "Unavailable", values: undefined }), "The estimate it named was cancelled"],
      [answered({ tag: "Pending", values: undefined }), "It had no final value to settle on"],
      [answered({ tag: "Ready", values: [34n, "ADV", 1n] }), "Nobody had bet on the side that won"],
      [{ tag: "Failed", values: undefined }, "The oracle couldn’t answer by the deadline"],
    ];
    const settled = await chain.readMarket();
    for (const [answer, why] of outcomes) {
      chain.readMarket.mockResolvedValue({
        ...settled,
        answer,
        state: { tag: "Void", values: undefined },
      });
      render(<Markets deployments={[deployment]} now={0n} />);
      const market = screen.getByRole("article", { name: "market 0" });
      await within(market).findByText(`${why}, so everyone gets their stake back.`);
      expect(within(market).getByText("VOID")).toBeTruthy();
      cleanup();
    }
  });

  it("writes the answer in the unit of the market's own series", async () => {
    const settled = await chain.readMarket();
    const answers = [
      ["US_GDP_2025Q3", ["INITIAL", 43n], "INITIAL 4.3%"],
      ["US_PAYEMS_CHG", ["FIRST", 147n], "FIRST +147K"],
    ] as const;
    for (const [series, [label, value], text] of answers) {
      chain.readMarket.mockResolvedValue({
        ...settled,
        answer: { tag: "Answered", values: [{ tag: "Ready", values: [value, label, 1n] }] },
      });
      render(
        <Markets
          deployments={[{ ...deployment, markets: [{ ...deployment.markets[0]!, series }] }]}
          now={0n}
        />,
      );
      expect(await screen.findByText(`The oracle answered ${text}, so NO won.`)).toBeTruthy();
      cleanup();
    }
  });

  it("says what an open market waits for, also once its deadline has passed", async () => {
    const m = deployment.markets[0]!;
    chain.readMarket.mockResolvedValue({
      ...(await chain.readMarket()),
      answer: { tag: "NotAsked", values: undefined },
      state: { tag: "Open", values: undefined },
    });
    const said = async (now: number) => {
      render(<Markets deployments={[deployment]} now={BigInt(now)} />);
      await screen.findByText("OPEN");
      const text = screen.getByRole("article", { hidden: true }).textContent;
      cleanup();
      return text;
    };
    expect(await said(m.betting_closes_at - 1)).toContain(
      "Betting closes Dec 20, 2026, 20:53 UTC. If the figure isn’t final by Dec 20, 2026, 21:51 UTC, everyone gets their stake back.",
    );
    expect(await said(m.betting_closes_at)).toContain(
      "Betting is closed. If the figure isn’t final by",
    );
    expect(await said(m.resolve_by)).toContain(
      "Its deadline has passed, and anyone can settle it.",
    );
  });

  it("keeps the recorded outcome and says so when a market can't be read", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    chain.readMarket.mockRejectedValue(new Error("rpc down"));
    render(<Markets deployments={[deployment]} now={0n} />);
    expect(
      await screen.findByText(
        "The market couldn’t be read just now: the network gave no clear answer",
      ),
    ).toBeTruthy();
    expect(screen.getByText("As recorded when it settled.")).toBeTruthy();
    expect(screen.queryByText(/rpc down/)).toBeNull();
  });

  it("lists the contracts of a run, the swap's too when it has one", () => {
    const { contracts } = deployment;
    render(
      <App
        deployments={[
          { ...deployment, contracts: { ...contracts, swap: { id: "CSWAP", deploy_tx: "d3" } } },
        ]}
      />,
    );
    const list = within(screen.getByRole("region", { name: "Don’t take the page’s word for it" }));
    expect(
      ["CORACLE", "CMARKET", "CSWAP"].map((id) =>
        list.getByText(id).closest("a")?.getAttribute("href"),
      ),
    ).toEqual(
      ["CORACLE", "CMARKET", "CSWAP"].map(
        (id) => `https://stellar.expert/explorer/testnet/contract/${id}`,
      ),
    );
  });

  it("says how to check that the live contracts run the code on GitHub", () => {
    render(<App deployments={[deployment]} />);
    const check = screen.getByRole("heading", { name: "Is it the code on GitHub?" })
      .nextElementSibling as HTMLElement;
    expect(
      within(check).getByRole("link", { name: "two commands check it" }).getAttribute("href"),
    ).toBe("https://github.com/bilgin-kocak/first-print#check-that-the-live-oracle-runs-this-code");
    expect(readFileSync(resolve(__dirname, "../../../README.md"), "utf8")).toContain(
      "\n### Check that the live oracle runs this code\n",
    );
  });

  it("shows June 2025 payrolls as attested-only, with no government hash", async () => {
    render(<More deployments={[deployment]} />);
    const section = openFold("Jobs figures flip too");
    const first = within(section).getByRole("article", { name: "First print, June 2025" });
    await within(first).findByText("On the oracle for good");
    expect(within(first).getByText("+147K")).toBeTruthy();
    expect(within(first).getByText("attested-only")).toBeTruthy();
    expect(within(first).getByText("none published")).toBeTruthy();
    expect(
      within(first).getByText("ALFRED vintage 2025-07-03").closest("a")?.getAttribute("href"),
    ).toContain("alfred.stlouisfed.org/graph/alfredgraph.csv?id=PAYEMS&vintage_date=2025-07-03");
    const bench = within(section).getByRole("article", { name: "Benchmark revision, June 2025" });
    expect(within(bench).getByText("−20K")).toBeTruthy();
    expect(within(bench).getByText("Not on this oracle")).toBeTruthy();
    expect(within(section).getAllByText("attested-only")).toHaveLength(4);
    expect(section.textContent).toContain(
      "Kalshi asked the same thing, and its rule named that month’s own report. It paid YES on 147,000 the same day, after 151,476 contracts.",
    );
    expect(
      within(section)
        .getByRole("link", { name: /Kalshi API record/ })
        .getAttribute("href"),
    ).toMatch(/historical\/markets\/KXPAYROLLS-25JUN-T0$/);
    expect(chain.readPeriod).toHaveBeenCalledWith(deployment, "US_PAYEMS_CHG", 202506);
    // The question box asks the first deployment, and this one has no record of the month.
    expect(within(section).queryByRole("link", { name: "Ask the oracle about it" })).toBeNull();
    cleanup();
    const record = {
      ...deployment.vintages[0]!,
      series: "US_PAYEMS_CHG",
      period: 202506,
      label: "FIRST",
      value: "147",
    };
    render(<More deployments={[{ ...deployment, vintages: [...deployment.vintages, record] }]} />);
    const link = within(openFold("Jobs figures flip too")).getByRole("link", {
      name: "Ask the oracle about it",
    });
    expect(link.getAttribute("href")).toBe("more.html#ask=US_PAYEMS_CHG/202506");
  });

  it("keep the records and the stories in folds, all closed at first", () => {
    const folds = (part: string) => {
      const all = [...document.querySelectorAll<HTMLDetailsElement>(`${part} .fold`)];
      expect(all.some((f) => f.open)).toBe(false);
      return all.map((f) => f.id);
    };
    render(<App deployments={[deployment]} />);
    expect(folds("#records")).toEqual(["limits", "config"]);
    cleanup();
    render(<More deployments={[deployment]} />);
    expect(folds("#stories")).toEqual([
      "evidence",
      "markets",
      "payrolls",
      "feed",
      "rules",
      "revision",
      "pensions",
    ]);
  });

  it("switches quarters, without a frame of the one before", async () => {
    render(<App deployments={[deployment]} />);
    await within(screen.getByRole("article", { name: "Advance estimate, Q3 2026" })).findByText(
      "On the oracle for good",
    );
    chain.readPeriod.mockReturnValue(new Promise(() => {}));
    fireEvent.click(
      within(screen.getByRole("group", { name: "Quarter" })).getByRole("button", {
        name: "Q1 2026",
      }),
    );
    await waitFor(() =>
      expect(chain.readPeriod).toHaveBeenLastCalledWith(deployment, "US_REAL_GDP_SAAR", 20261),
    );
    expect(
      within(screen.getByRole("article", { name: "Advance estimate, Q1 2026" })).getByText(
        "Reading the oracle",
      ),
    ).toBeTruthy();
    const timeline = within(document.querySelector<HTMLElement>("#timeline")!);
    for (const value of ["2.0%", "1.6%", "2.1%"]) expect(timeline.getByText(value)).toBeTruthy();
  });

  it("goes to the newest quarter when the picked one isn't on record", () => {
    const later = { ...deployment, vintages: [{ ...deployment.vintages[0]!, period: 20264 }] };
    const { rerender } = render(<Timeline deployments={[later]} now={0n} />);
    const quarter = (name: string) =>
      within(screen.getByRole("group", { name: "Quarter" })).queryByRole("button", { name });
    fireEvent.click(quarter("Q4 2026")!);
    expect(quarter("Q4 2026")!.getAttribute("aria-pressed")).toBe("true");
    rerender(<Timeline deployments={[deployment]} now={0n} />);
    expect(quarter("Q4 2026")).toBeNull();
    expect(quarter("Q3 2026")!.getAttribute("aria-pressed")).toBe("true");
  });

  it("work with no deployment file", () => {
    render(<App deployments={[]} />);
    expect(document.querySelector("header.top img")?.getAttribute("src")).toMatch(/logo\.svg$/);
    cleanup();
    render(<More deployments={[]} />);
    expect(screen.getByText("No deployment file in this build.")).toBeTruthy();
    expect(screen.getAllByText("No oracle in this build").length).toBeGreaterThan(0);
  });
});

describe("TamperPanel", () => {
  const input = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;
  const choose = (...files: File[]) => fireEvent.change(input(), { target: { files } });
  const text = (name: string, content: string) => new File([content], name);
  const newer = async (content: string) => ({
    ...second,
    tx_hash: "ab".repeat(32),
    memo_hex: await sha256Hex(new TextEncoder().encode(content)),
  });

  it("asks Horizon again with every file, so a posting made since the page was opened counts", async () => {
    render(<TamperPanel />);
    choose(text("third.pdf", "a release that this repo doesn’t have"));
    await screen.findByText("No match");
    horizon.latestPostings.mockResolvedValueOnce([
      await newer("a release that this repo doesn’t have"),
    ]);
    choose(text("other.pdf", "something else"));
    await screen.findByRole("heading", { name: "other.pdf" });
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain("No match among 16 Commerce memos"),
    );
    // The earlier file is compared with the new list too.
    expect(screen.getByText("third.pdf").closest("li")?.textContent).toContain("Matches");
  });

  it("doesn't refuse a file for good as long as it hasn't seen Horizon's list", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let answer: (postings: unknown[]) => void = () => {};
    horizon.latestPostings.mockReturnValue(new Promise((r) => (answer = r)));
    render(<TamperPanel />);
    choose(text("third.pdf", "new"));
    const says = () => screen.getByRole("status").textContent;
    await screen.findByText("No match so far");
    expect(says()).toContain("The latest postings are still loading from Horizon.");
    expect(says()).not.toContain("refuses");
    answer([await newer("new")]);
    await screen.findByText("Matches");
    cleanup();

    horizon.latestPostings.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<TamperPanel />);
    choose(text("third.pdf", "new"));
    await waitFor(() => expect(says()).toContain("a newer posting could still have it"));
    horizon.latestPostings.mockReset().mockResolvedValue([]);
  });

  it("names every file it couldn't read, also when others in the same drop were fine", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const broken = (name: string) =>
      Object.assign(text(name, ""), { arrayBuffer: () => Promise.reject(new Error("moved")) });
    render(<TamperPanel />);
    fireEvent.drop(input().closest("label")!, {
      dataTransfer: { files: [broken("a.pdf"), text("b.pdf", "b"), broken("c.pdf")] },
    });
    expect((await screen.findByRole("alert")).textContent).toBe(
      "a.pdf, c.pdf couldn’t be read. Try again.",
    );
    expect(screen.getByRole("heading", { name: "b.pdf" })).toBeTruthy();
  });

  it("empties the field after each choice, so that the same file can be chosen again", async () => {
    const value = vi.spyOn(HTMLInputElement.prototype, "value", "set");
    render(<TamperPanel />);
    choose(text("third.pdf", "new"));
    await screen.findByText("No match");
    expect(value.mock.contexts.at(-1)).toBe(input());
    expect(value).toHaveBeenLastCalledWith("");
  });

  it("rejects an edited PDF and accepts BEA's original", async () => {
    render(<TamperPanel />);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const original = fixturePdf("gdp3q26-adv.pdf");
    const edited = original.slice();
    edited[100] = edited[100]! ^ 0xff;
    fireEvent.change(input, {
      target: { files: [new File([edited], "edited.pdf", { type: "application/pdf" })] },
    });
    await screen.findByText("No match");
    fireEvent.change(input, {
      target: { files: [new File([original], "gdp3q26-adv.pdf", { type: "application/pdf" })] },
    });
    await screen.findByText("Matches");
    expect(screen.getByText(", BEA’s advance estimate for Q3 2026")).toBeTruthy();
  });

  it("refuses the BEA file whose hash Commerce never posted, and shows both hashes", async () => {
    const file = "gdp3q25-updated.pdf";
    mockFetch((u) =>
      u.endsWith(`pdf/${file}`) ? new Response(fixturePdf(file).slice().buffer) : undefined,
    );
    render(<TamperPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Check a real mismatch" }));
    await screen.findByText("No match");
    const p = posting("f9e7e6c0");
    expect(screen.getByText(p.memo_hex)).toBeTruthy();
    expect(
      screen.getByText("d63fc0840287f50502d90431aceb411a8e197b7c0b2e6d44ea0a165f0a06dd10"),
    ).toBeTruthy();
    expect(screen.getByText("posting").getAttribute("href")).toBe(
      `https://stellar.expert/explorer/public/tx/${p.tx_hash}`,
    );
    expect(
      screen.getByText(/BEA’s server dates this copy Jan 22, 2026, 16:24 UTC, after the posting/),
    ).toBeTruthy();
  });

  it("says which memos count: the committed ones, and newer ones if Horizon has any", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const says = (text: string) =>
      screen.findByText(
        (_, e) =>
          e?.tagName === "P" && e.textContent.includes(`memos that Commerce has posted, ${text}.`),
      );
    render(<TamperPanel />);
    expect(await says("and Horizon shows nothing newer right now")).toBeTruthy();
    cleanup();
    horizon.latestPostings.mockResolvedValueOnce([second, { ...second, tx_hash: "ab".repeat(32) }]);
    render(<TamperPanel />);
    expect(await says("plus 1 newer posting read from Horizon just now")).toBeTruthy();
    cleanup();
    horizon.latestPostings.mockRejectedValueOnce(
      new Error("Horizon answered 503 for https://horizon.stellar.org/accounts"),
    );
    render(<TamperPanel />);
    expect(await says("and Horizon can’t be reached, so only those count here")).toBeTruthy();
  });

  it("says so when a file can't be loaded, and lets the visitor try again", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const file = "gdp3q26-2nd.pdf";
    const answers = [
      () => Promise.reject(new TypeError("Failed to fetch")),
      async () => new Response("", { status: 503 }),
      async () => new Response(fixturePdf(file).slice().buffer),
    ];
    vi.stubGlobal("fetch", (u: string) =>
      String(u).endsWith(`pdf/${file}`) ? answers.shift()!() : new Promise(() => {}),
    );
    render(<TamperPanel />);
    const check = screen.getByRole("button", { name: "Check BEA’s PDF" });
    for (let i = 0; i < 2; i++) {
      fireEvent.click(check);
      expect(check.getAttribute("aria-disabled")).toBe("true");
      expect((await screen.findByRole("alert")).textContent).toBe(
        `${file} couldn’t be read. Try again.`,
      );
      await waitFor(() => expect(check.getAttribute("aria-disabled")).toBeNull());
    }
    fireEvent.click(check);
    await screen.findByText("Matches");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
