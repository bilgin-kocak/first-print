/** The page's opening, the days that were corrected after they had been paid, and US growth. */
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import aid from "../../../fixtures/cases/aid-on-stellar.json";
import landfalls from "../../../fixtures/cases/landfalls.json";
import weather from "../../../fixtures/markets/weather.json";
import { Growth } from "../src/components/Growth";
import { Heat } from "../src/components/Heat";
import { Hero } from "../src/components/Hero";
import { DEPLOYMENTS } from "../src/data";
import { PAID_ANOTHER, US_HIGHS } from "../src/heat";
import { headline } from "../src/question";
import { deploymentOf } from "./builders";
import { openFold } from "./helpers";

const aided = deploymentOf({
  contracts: { aid: { id: "CAID", deploy_tx: "d" } },
  vintages: DEPLOYMENTS[0]!.vintages,
});
const texts = (container: HTMLElement, selector: string) =>
  [...container.querySelectorAll(selector)].map((e) => e.textContent);
const hrefs = (inside: HTMLElement) =>
  within(inside)
    .getAllByRole("link")
    .map((a) => a.getAttribute("href"));

afterEach(cleanup);

describe("Hero", () => {
  it("opens with one storm's two official figures and the button that pays on them", () => {
    const { container } = render(<Hero deployment={aided} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Official numbers get corrected. Pay on the first, the final, or both.",
    );
    expect(texts(container, ".print-value")).toEqual(["920 mb", "932 mb"]);
    expect(screen.getByRole("button", { name: "Send storm aid on testnet" })).toBeTruthy();
    expect(screen.getByText(/Runs on Stellar testnet with test money/)).toBeTruthy();
  });

  it("still says what the page is for when the build has no deployment", () => {
    const { container } = render(<Hero />);
    expect(container.querySelector(".print-value")).toBeNull();
    expect(screen.getByText(/First Print is an oracle on Stellar/)).toBeTruthy();
  });

  it("says who pays aid over Stellar, how long a bond waited and how often a figure changes, as the sources have it", () => {
    const { container } = render(<Hero deployment={aided} />);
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
  it("shows the two official answers and the transactions behind them", () => {
    const { container } = render(<Growth deployments={DEPLOYMENTS} />);
    expect(container.querySelector(".fork-question")!.textContent).toBe(
      "Was Q3 2026 real GDP growth above 4.0%?",
    );
    expect(container.querySelector(".prints-line")!.textContent).toBe("4.0%");
    expect(texts(container, ".print-value")).toEqual(["3.4%", "4.3%"]);
    expect(texts(container, ".print .stamp")).toEqual(["NO", "YES"]);
    const demo = DEPLOYMENTS.find((d) => d.kind === "demo")!;
    for (const side of headline())
      expect(demo.markets.map((m) => m.settle?.tx)).toContain(side.settleTx);
    expect(
      screen.getAllByRole("link", { name: /market settled/i }).map((a) => a.textContent),
    ).toEqual(["Test market settled NO", "Test market settled YES"]);
  });

  it("claims no settlement when the build has no demo run", () => {
    render(<Growth deployments={[]} />);
    expect(screen.queryByText(/settled/)).toBeNull();
    expect(screen.getByText("4.3%")).toBeTruthy();
  });
});
