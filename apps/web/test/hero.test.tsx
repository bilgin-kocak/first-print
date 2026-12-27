/** The page's opening, and the two pairs of official figures: Houston's high and US growth. */
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import weather from "../../../fixtures/markets/weather.json";
import { Growth } from "../src/components/Growth";
import { Heat } from "../src/components/Heat";
import { Hero } from "../src/components/Hero";
import { DEPLOYMENTS } from "../src/data";
import { PAID_ANOTHER, US_HIGHS } from "../src/heat";
import { headline } from "../src/question";
import { openFold } from "./helpers";

const deployment = DEPLOYMENTS[0]!;
const texts = (container: HTMLElement, selector: string) =>
  [...container.querySelectorAll(selector)].map((e) => e.textContent);
const hrefs = (inside: HTMLElement) =>
  within(inside)
    .getAllByRole("link")
    .map((a) => a.getAttribute("href"));

afterEach(cleanup);

describe("Hero", () => {
  it("opens with one day's two official highs, and what each one means for the money", () => {
    const { container } = render(<Hero deployment={deployment} />);
    const pair = screen.getByRole("group", { name: "One question, two official answers" });
    expect(within(pair).getByText("How hot was it in Houston on Jul 4, 2026?")).toBeTruthy();
    expect(texts(container, ".print-value")).toEqual(["99°F", "95°F"]);
    expect(texts(container, ".print .stamp")).toEqual([
      "Kalshi paid 99° to 100°",
      "Would pay 95° to 96°",
    ]);
    expect(container.querySelector(".fork-why")!.textContent).toContain(
      "on five days in a row: every high from Jul 2 to Jul 6 was corrected after the bets had been paid",
    );
  });

  it("links both figures to their documents, and the later one to the oracle's answer", () => {
    render(<Hero deployment={deployment} />);
    const pair = screen.getByRole("group", { name: "One question, two official answers" });
    const stored = deployment.vintages.filter((v) => v.series === "HOU_HIGH_TEMP_F");
    const url = (label: string) => stored.find((v) => v.label === label)!.source_url;
    expect(within(pair).getByRole("link", { name: "The report" }).getAttribute("href")).toBe(
      url("MORNING"),
    );
    expect(
      within(pair).getByRole("link", { name: "The corrected table" }).getAttribute("href"),
    ).toBe(url("CORRECTED"));
    expect(within(pair).getByRole("link", { name: "Ask the oracle" }).getAttribute("href")).toBe(
      "#ask=HOU_HIGH_TEMP_F/20260704",
    );
  });

  it("still says what happened when the build has no deployment, and links to no record then", () => {
    const { container } = render(<Hero />);
    expect(texts(container, ".print-value")).toEqual(["99°F", "95°F"]);
    expect(screen.queryByRole("link", { name: "Ask the oracle" })).toBeNull();
  });

  it("says how much is bet on such numbers and how often they change, as the sources have it", () => {
    const { container } = render(<Hero deployment={deployment} />);
    const { highs, polymarket } = weather;
    const count = (n: number) => n.toLocaleString("en-US");
    const [onChain, kalshi, changed] = texts(container, ".stakes li");
    expect(onChain).toMatch(
      /^\$\d+\.\d million was bet on daily temperatures on Polymarket from Dec 1 to Dec 25, 2026, in about \d+ new markets a day\./,
    );
    expect(onChain).toContain(`$${(polymarket.volume_usd / 1e6).toFixed(1)} million`);
    expect(kalshi).toMatch(/^1\.5 billion contracts have traded on Kalshi’s weather markets\./);
    expect(changed).toBe(
      `${count(highs.changed_by_morning)} of ${count(highs.days)} highs in 20 US cities since Jan 1, 2025 were different in the next morning’s report than in the evening’s.`,
    );
  });

  it("says on the first screen that this is a testnet", () => {
    render(<Hero />);
    expect(screen.getByText(/Runs on Stellar testnet/)).toBeTruthy();
  });

  it("leads to tomorrow's markets while one takes bets, and otherwise to asking the oracle", () => {
    const { rerender } = render(<Hero betting />);
    expect(
      screen.getByRole("link", { name: "Bet on tomorrow’s high in New York" }).getAttribute("href"),
    ).toBe("#weather");
    rerender(<Hero />);
    expect(screen.getByRole("link", { name: "Try it live" }).getAttribute("href")).toBe("#try");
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
