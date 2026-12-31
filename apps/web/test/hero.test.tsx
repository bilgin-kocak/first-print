/** How both pages open, the days that were corrected after they had been paid, and US growth. */
import { readFileSync } from "node:fs";
import type { PeriodState, Vintage } from "@first-print/bindings/oracle";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import aid from "../../../fixtures/cases/aid-on-stellar.json";
import landfalls from "../../../fixtures/cases/landfalls.json";
import { postings } from "../../../fixtures/commerce/postings.json";
import weather from "../../../fixtures/markets/weather.json";
import { Growth } from "../src/components/Growth";
import { Heat } from "../src/components/Heat";
import { Hero } from "../src/components/Hero";
import { Storms } from "../src/components/Storms";
import { Tests } from "../src/components/Tests";
import { DEPLOYMENTS } from "../src/data";
import { PAID_ANOTHER, US_HIGHS } from "../src/heat";
import type { Reading } from "../src/readings";
import { growth, jobs } from "../src/revised-answers";
import { bothWays } from "./aid-contract";
import { deploymentOf, vintage } from "./builders";
import { openFold } from "./helpers";

const aided = deploymentOf({
  contracts: { aid: { id: "CAID", deploy_tx: "d" } },
  vintages: DEPLOYMENTS[0]!.vintages,
});
const texts = (container: HTMLElement, selector: string) =>
  [...container.querySelectorAll(selector)].map((e) => e.textContent.replaceAll("\u00a0", " "));
const hrefs = (inside: HTMLElement) =>
  within(inside)
    .getAllByRole("link")
    .map((a) => a.getAttribute("href"));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Hero", () => {
  const live = deploymentOf({
    kind: "live",
    contracts: {
      aid: { id: "CAID", deploy_tx: "d" },
      witness: { id: "CWITNESS", deploy_tx: "w", workflow: "x@y", owner: "1" },
    },
  });
  const demo = DEPLOYMENTS.find((d) => d.kind === "demo")!;
  const settle = () => screen.queryByRole("button", { name: "Settle it both ways" });

  it("opens with the brief's question and two official estimates that answer it differently", () => {
    const { container } = render(<Hero deployments={[live, demo]} />);
    expect(texts(container, "h1")).toEqual([
      "When reality gets revised, which version should your smart contract believe?",
    ]);
    expect(texts(container, ".fork-question")).toEqual(["Was Q3 2026 real GDP growth above 4.0%?"]);
    expect(texts(container, ".print-name")).toEqual([
      "First print Oct 29, 2026",
      "Second estimate Nov 25, 2026",
    ]);
    expect(texts(container, ".print-value")).toEqual(["3.4%", "4.3%"]);
    expect(texts(container, ".print .stamp")).toEqual(["NO", "YES"]);
  });

  it("links the government's hash of both reports and the test markets that settled on them", () => {
    render(<Hero deployments={[live, demo]} />);
    const to = (name: string | RegExp) =>
      screen.getAllByRole("link", { name }).map((a) => a.getAttribute("href")!.split("/").pop());
    const posted = postings
      .filter((p) => /^2026-1[01]/.test(p.posted_at))
      .map((p) => p.tx_hash)
      .sort();
    expect(posted).toHaveLength(2);
    expect(to("Government hash").sort()).toEqual(posted);
    const settled = demo.markets.map((m) => m.settle?.tx);
    expect(to(/^Test market settled/)).toHaveLength(2);
    for (const tx of to(/^Test market settled/)) expect(settled).toContain(tx);
  });

  it("settles the question both ways at one press, and leads on to the payment and the robbery", async () => {
    vi.spyOn(Element.prototype, "scrollIntoView");
    const f = bothWays({ ADV: 34n, SECOND: 43n });
    const { container } = render(<Hero deployments={[live, demo]} chainFor={() => f.chain} />);
    expect(container.querySelector(".run-steps")).toBeNull();
    fireEvent.click(settle()!);
    await waitFor(() =>
      expect(texts(container, ".run-status")[0]).toMatch(
        /^Same question, same contract: nothing on the first print and 100 XLM on the second estimate, \d+ seconds after your click\. Stellar’s public server, Horizon, shows 100 XLM to the house and 100 XLM to the bettor\. See the payment, or try to rob the oracle$/,
      ),
    );
    expect(f.terms()).toMatchObject({
      oracle: "CWITNESS",
      series: "US_REAL_GDP_SAAR",
      period: 20263,
      cmp: { tag: "Gte" },
      scale: 1,
      parts: [
        { on: [{ tag: "Label", values: ["ADV"] }], threshold: 41n },
        { on: [{ tag: "Label", values: ["SECOND"] }], threshold: 41n },
      ],
    });
    expect(texts(container, ".print-pays")).toEqual(["NOPaid nothing", "YESPaid 100 XLM"]);
    expect(screen.getByRole("link", { name: "See the payment" }).getAttribute("href")).toContain(
      "t-pay",
    );
    expect(screen.getByRole("button", { name: "Settle it again" })).toBeTruthy();
  });

  it("names who has the problem before it says what Commerce posts", () => {
    const { container } = render(<Hero deployments={[live, demo]} />);
    const [say] = texts(container, ".hero-say p");
    expect(say).toMatch(/^Prediction markets pay on official numbers/);
    expect(say!.indexOf("US Commerce Department")).toBeGreaterThan(0);
  });

  it("links what another author's market paid on both estimates, and says whose copy it is", () => {
    const { container } = render(<Hero deployments={[live, demo]} />);
    expect(texts(container, ".other-market")).toEqual([
      "It works with markets that already exist. Our copy of Stellar Hedge, another author’s market on Stellar, settled this question NO on the first print and YES on the second estimate, without a changed line of its code. See both markets",
    ]);
    const { threshold, markets } = demo.hedge!;
    // The same line as the question above, in the feed's 14 decimals.
    expect(BigInt(threshold)).toBe(4n * 10n ** 14n);
    const links = hrefs(container.querySelector<HTMLElement>(".other-market")!);
    expect(links.slice(0, 2).map((l) => l!.split("/").pop())).toEqual(
      markets.map((m) => m.resolve!.tx),
    );
  });

  it("still asks the question when the build has no contracts to settle it", () => {
    const { container } = render(<Hero deployments={[]} />);
    expect(container.querySelector(".other-market")).toBeNull();
    expect(settle()).toBeNull();
    expect(texts(container, ".print-value")).toEqual(["3.4%", "4.3%"]);
    expect(screen.queryByRole("link", { name: /^Test market settled/ })).toBeNull();
  });

  it("says who needs it first, as the sources have it", () => {
    const { container } = render(<Hero deployments={[live, demo]} />);
    const [changed, traded, cancelled] = texts(container, ".stakes li");
    expect(changed).toBe(
      "74 of 601 times, a later estimate of US jobs or growth gave another answer than the one Kalshi had paid by its rules. See when, and buy cover",
    );
    expect(jobs.changed.questions + growth.changed.questions).toBe(74);
    expect(jobs.followed.questions + growth.followed.questions).toBe(601);
    expect(traded).toContain(
      "$3.8 billion is the volume that Polymarket shows for events of the past year",
    );
    expect(cancelled).toBe(
      "2.2 million contracts were traded on Kalshi on growth in Q3 2025. The estimate that its rule named was cancelled, and it settled at 3.8% anyway. The first official figure was 4.3%. Our contract refunds everyone",
    );
  });

  it("says no more about the tests than there are", () => {
    const { container } = render(<Hero deployments={[live, demo]} />);
    const [, said] = /more than ([\d,]+) tests/.exec(container.textContent)!;
    // AGENTS.md has what the two suites print.
    const agents = readFileSync("AGENTS.md", "utf8");
    const [, typescript] = /Tests {2}(\d+) passed/.exec(agents)!;
    const rust = /`cargo test --workspace`: (.*)/
      .exec(agents)![1]!
      .match(/\((?:\d+)(?: tests)?\)/g)!;
    const counted = rust.reduce((n, x) => n + parseInt(x.slice(1), 10), Number(typescript));
    expect(counted).toBeGreaterThan(Number(said!.replace(",", "")));
  });
});

describe("Storms", () => {
  it("opens the second page with one storm's two official figures and the button that pays on them", () => {
    const { container } = render(<Storms deployment={aided} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "More to try: storm aid, and a bet on one evening in Paris",
    );
    expect(texts(container, ".print-value")).toEqual(["920 mb", "932 mb"]);
    expect(screen.getByRole("button", { name: "Send storm aid on testnet" })).toBeTruthy();
    expect(screen.getByText(/Runs on Stellar testnet with test money/)).toBeTruthy();
  });

  it("still says what it is for when the build has no deployment", () => {
    const { container } = render(<Storms />);
    expect(container.querySelector(".print-value")).toBeNull();
    expect(container.textContent).toContain("First Print is an oracle on Stellar");
  });

  it("says who pays aid over Stellar, how long a bond waited and how often a figure changes, as the sources have it", () => {
    const { container } = render(<Storms deployment={aided} />);
    const [paid, waited, changed] = texts(container, ".stakes li");
    expect(paid).toBe(
      "$4.6 million in USDC had gone to 2,500 households in Ukraine over Stellar by the second year of the UN refugee agency’s cash programme.",
    );
    expect(aid.quotes.paid.quote).toContain("USD 4.6 million to 2,500 households");
    expect(waited).toBe(
      "101 days is how long Mexico’s storm bond waited for Patricia’s final report, because its terms named that one. It paid $50 million.",
    );
    expect(changed).toContain(
      "19 of 25 major hurricanes since 2015 have another pressure at landfall in the final report than in the first bulletin, by up to 12 mb.",
    );
    const changes = landfalls.storms.map((s) => Math.abs(s.final.mb - s.first.mb));
    expect(changes).toHaveLength(25);
    expect(changes.filter((c) => c > 0)).toHaveLength(19);
    expect(Math.max(...changes)).toBe(12);
  });
});

describe("the days that were corrected after they had been paid", () => {
  it("are listed with the range that was paid and the one that the record is in", () => {
    render(<Heat />);
    const fold = openFold("In July 2026 Houston’s high was corrected five days in a row");
    const rows = within(fold).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(PAID_ANOTHER.length);
    const fourth = rows.find((r) => r.textContent.startsWith("Houston, Jul 4, 2026"))!;
    expect([...fourth.children].slice(1).map((c) => c.textContent)).toEqual([
      "99°F",
      "95°F",
      "99° to 100°",
      "95° to 96°",
    ]);
    expect(hrefs(fourth)).toEqual([expect.stringContaining("KXHIGHTHOU-26JUL04")]);
    for (const d of PAID_ANOTHER) expect(d.kalshi.paid).not.toBe(d.kalshi.record_is_in);
  });

  it("are few, and the page says so", () => {
    render(<Heat />);
    const fold = openFold("In July 2026 Houston’s high was corrected five days in a row");
    expect(fold.textContent).toContain("almost always right");
    expect(fold.textContent).toContain(`${US_HIGHS.changedLater} were different`);
    const { highs } = weather;
    const count = (n: number) => n.toLocaleString("en-US");
    expect(fold.textContent).toContain(
      `of ${count(highs.days)} daily highs in 20 US cities since Jan 1, 2025, ${count(highs.changed_by_morning)} were different in the next morning’s report`,
    );
    expect(fold.textContent).toContain(`“${weather.polymarket.sentence}”`);
  });
});

describe("Growth", () => {
  /** The heading, and the answer on each card. */
  function show(period: number, deployments = DEPLOYMENTS, read?: Reading<PeriodState>) {
    const { container } = render(
      <Growth
        period={period}
        deployments={deployments}
        read={read ?? { state: "loading" }}
        now={0n}
      />,
    );
    const answers = [...container.querySelectorAll(".version")].map(
      (card) => card.querySelector(".stamp")?.textContent,
    );
    return [container.querySelector("h3")!.textContent.replaceAll("\u00a0", " "), answers] as const;
  }

  it("asks a question, and gives the answer of every official estimate", () => {
    const [question, answers] = show(20263);
    expect(question).toBe("Was Q3 2026 real GDP growth above 4.0%?");
    expect(answers.slice(0, 2)).toEqual(["NO", "YES"]);
    expect(screen.getByText(/^The first print, Oct\s29,\s2026$/)).toBeTruthy();
    cleanup();
    expect(show(20261)).toEqual([
      "Was Q1 2026 real GDP growth at least 2.0%?",
      ["YES", "NO", "YES"],
    ]);
  });

  it("links the test markets that settled on these answers", () => {
    show(20263);
    const { markets } = DEPLOYMENTS.find((d) => d.kind === "demo")!;
    const links = screen.getAllByRole("link", { name: /^settled/ });
    expect(links.map((a) => a.textContent)).toEqual(["settled NO", "settled YES"]);
    const settled = markets.map((m) => m.settle?.tx);
    for (const a of links) expect(settled).toContain(a.getAttribute("href")!.split("/").pop());
    cleanup();
    show(20263, [DEPLOYMENTS[0]!]);
    expect(screen.queryByText(/^settled/)).toBeNull();
  });

  it("answers only by what is final on the oracle", () => {
    const tx = "ab".repeat(32);
    const at = (label: string, value: bigint, tag: Vintage["status"]["tag"]) =>
      vintage(label, value, tx, { tag, values: undefined });
    const read = (...vintages: Vintage[]): Reading<PeriodState> => ({
      state: "ok",
      value: { skipped: [], vintages },
    });
    const answers = (r: Reading<PeriodState>) => show(20263, DEPLOYMENTS, r)[1];
    expect(answers(read(at("ADV", 34n, "Final"), at("SECOND", 43n, "Proposed")))).toEqual([
      "NO",
      undefined,
      undefined,
    ]);
    cleanup();
    expect(answers(read(at("ADV", 34n, "Voided"), at("SECOND", 43n, "Disputed")))).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it("asks nothing about a quarter that isn't on the oracle", () => {
    expect(show(20252)).toEqual(["BEA’s estimates for Q2 2025", [undefined, undefined, undefined]]);
    expect(screen.queryByText(/decides who gets paid/)).toBeNull();
    expect(screen.getByText(/^The oracle starts with Q4 2025, so these estimates aren’t on it/));
    cleanup();
    expect(show(20263, [])[0]).toBe("BEA’s estimates for Q3 2026");
    // The second estimate and the third, whose hash is missing.
    expect(screen.getAllByText("4.3%")).toHaveLength(2);
  });
});

describe("Tests", () => {
  it("says how the code is checked, and where to see it", () => {
    render(<Tests />);
    const list = screen.getByRole("list", { name: "How the code is checked" });
    expect(hrefs(list)).toEqual([
      expect.stringMatching(/actions\/workflows\/ci\.yml$/),
      expect.stringMatching(/actions\/workflows\/mutants\.yml$/),
      expect.stringMatching(/#check-that-the-live-oracle-runs-this-code$/),
    ]);
  });
});
