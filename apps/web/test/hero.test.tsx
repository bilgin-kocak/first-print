/** How both pages open, the days that were corrected after they had been paid, and US growth. */
import type { PeriodState, Vintage } from "@first-print/bindings/oracle";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import aid from "../../../fixtures/cases/aid-on-stellar.json";
import landfalls from "../../../fixtures/cases/landfalls.json";
import paris from "../../../fixtures/markets/paris.json";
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

afterEach(cleanup);

describe("Hero", () => {
  const sources = (container: HTMLElement) =>
    [...container.querySelectorAll<HTMLAnchorElement>("a[href]")].map((a) => a.href);

  it("opens with what was paid on one evening and what the record says, and settles the bet", () => {
    const { container } = render(
      <Hero
        deployment={deploymentOf({
          contracts: {
            aid: { id: "CAID", deploy_tx: "d" },
            witness: { id: "CWITNESS", deploy_tx: "w", workflow: "x@y", owner: "1" },
          },
        })}
      />,
    );
    expect(texts(container, "h1")).toEqual([
      "The bet paid on 22 °C. The official record says 18.9 °C.",
    ]);
    expect(screen.getByRole("button", { name: "Settle this bet both ways" })).toBeTruthy();
    expect(sources(container)).toEqual(
      expect.arrayContaining([
        "https://polymarket.com/event/highest-temperature-in-paris-on-april-15-2026",
        ...paris.press.filter((p) => /complaint/.test(p.quote)).map((p) => p.url),
      ]),
    );
    // The police have a complaint. Nobody has been found to have done anything.
    expect(container.textContent).toContain(
      "Polymarket paid on the jump, as its rules say, and one trader made $21,398 with a $119 bet. A complaint about possible tampering went to the police.",
    );
    expect(container.textContent.match(/tamper|hack|manipulat|cheat/gi)).toEqual(["tamper"]);
  });

  it("still says what the page is for when the build has no deployment", () => {
    render(<Hero />);
    expect(screen.queryByRole("button", { name: /Settle/ })).toBeNull();
    expect(screen.getByText(/First Print is an oracle that keeps the first number/)).toBeTruthy();
  });

  it("says how much is bet, how often a number changes and what the government posts, as the sources have it", () => {
    const { container } = render(<Hero />);
    const [bet, changed, hashes] = texts(container, ".stakes li");
    expect(weather.polymarket.volume_usd).toBeGreaterThan(34_650_000);
    expect(weather.polymarket.volume_usd).toBeLessThan(34_750_000);
    expect(bet).toContain(
      "$34.7 million is the volume that Polymarket shows on cities’ daily highs and lows, December 1 to 25, 2026.",
    );
    expect(changed).toBe(
      "74 of 601 times, a later estimate of US jobs or growth gave another answer than the one Kalshi had paid by its rules. See when",
    );
    expect(jobs.changed.questions + growth.changed.questions).toBe(74);
    expect(jobs.followed.questions + growth.followed.questions).toBe(601);
    expect(screen.getByRole("link", { name: "See when" }).getAttribute("href")).toBe(
      "more.html#often",
    );
    expect(hashes).toBe(
      "15 hashes of GDP reports are on Stellar mainnet, posted by the US Commerce Department. We sign a growth figure only if its report has one of them. Check one",
    );
    expect(postings).toHaveLength(15);
  });
});

describe("Storms", () => {
  it("opens the second page with one storm's two official figures and the button that pays on them", () => {
    const { container } = render(<Storms deployment={aided} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "More to try: aid, bets and cover on numbers that get corrected",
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
