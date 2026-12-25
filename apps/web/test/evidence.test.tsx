import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import found from "../../../fixtures/feeds/ampleforth-bea-revision.json";
import cancelled from "../../../fixtures/markets/gdp-q3-2025.json";
import { Evidence } from "../src/components/Evidence";
import { Feed } from "../src/components/Feed";
import { Revision } from "../src/components/Revision";
import { Rules } from "../src/components/Rules";
import type { MarketRecord } from "../src/data";
import { FEED, feedQuarters } from "../src/feed";
import { deploymentOf } from "./builders";

afterEach(cleanup);

const market = (id: number, policy: string, state: string, tx: string): MarketRecord => ({
  name: policy,
  id,
  question: "Was Q3 2025 real GDP growth above 4.0%?",
  series: "US_GDP_2025Q3",
  period: 20253,
  policy,
  cmp: "Gt",
  threshold: "40",
  betting_closes_at: 1,
  resolve_by: 2,
  create_tx: "c".repeat(64),
  bets: [],
  settle: { state, answer: "", tx },
  claims: [],
});
const demo = deploymentOf({
  markets: [
    market(3, "Label(ADV)", '{"tag":"Void"}', "a".repeat(64)),
    market(4, "FirstPrint", '{"tag":"Resolved","values":[{"tag":"Yes"}]}', "b".repeat(64)),
  ],
});

describe("Revision", () => {
  it("divides what the contract divided on each side of BEA's change, to scale, with a link to the chain for each", () => {
    render(<Revision />);
    const line = document.querySelector(".targets") as HTMLElement;
    const [before, wrong, after] = within(line).getAllByRole("listitem") as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    expect(line.getAttribute("style")).toContain("5fr) minmax(0, 11fr) minmax(0, 4fr)");
    expect(before.textContent).toMatch(/Until Oct 2, 2023\$1\.165127\.178 ÷ 109\.195/);
    expect(wrong.textContent).toMatch(
      /From Oct 3, 2023\$1\.104 instead of \$1\.166120\.551 ÷ 109\.195.*wrong for 11 daily runs\. In 6 of them.*898,851 tokens/,
    );
    expect(after.textContent).toMatch(/From Oct 14, 2023\$1\.166120\.551 ÷ 103\.422/);
    for (const li of [before, wrong, after]) {
      const [index, base] = li.querySelector(".gap-sum")!.textContent.split(" ÷ ").map(Number) as [
        number,
        number,
      ];
      expect(li.querySelector(".gap-figure")!.textContent).toMatch((index / base).toFixed(3));
    }
    expect(
      within(after)
        .getAllByRole("link")
        .map((a) => a.getAttribute("href")),
    ).toEqual(
      [found.proposal.created_tx, found.proposal.executed_tx].map(
        (tx) => `https://etherscan.io/tx/${tx}`,
      ),
    );
  });

  it("quotes the proposal word for word and claims no use of First Print", () => {
    const { container } = render(<Revision />);
    const text = container.textContent;
    expect(found.proposal.quotes.next).toContain(
      /“(alternative data sources[^”]*)”/.exec(text)![1]!,
    );
    expect(text).toContain("then worth about $32 million");
    expect(text).toContain(
      "Ampleforth doesn’t use First Print, and the live oracle carries this index’s quarterly change, not its level.",
    );
  });
});

describe("Evidence", () => {
  it("dates what BEA, Kalshi and Polymarket did, with a link for each", () => {
    render(<Evidence deployments={[]} />);
    const events = within(document.querySelector(".gap-line") as HTMLElement).getAllByRole(
      "listitem",
    );
    const [before, due, settled, first] = events as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    expect(events).toHaveLength(4);
    expect(before.textContent).toMatch(
      /Sep 25, 2025.*3\.8%.*third estimate for the second quarter/,
    );
    expect(due.textContent).toMatch(/No figure for Q3.*Oct 30, 2025.*None/);
    expect(settled.textContent).toMatch(
      /Nov 24, 2025.*3\.8%.*Settled NO.*all 9 of its Q3 markets on this figure, 2,240,243 contracts/,
    );
    expect(within(settled).getByRole("link").getAttribute("href")).toBe(
      cancelled.kalshi.flipped.source_url,
    );
    expect(first.textContent).toMatch(
      /Dec 23, 2025.*4\.3%.*Would be YES.*Polymarket had named the same cancelled one\. It waited/,
    );
    expect(
      within(first).getByRole("link", { name: "Government hash" }).getAttribute("href"),
    ).toMatch(/public\/tx\/fab624397944/);
    expect(
      within(first).getByRole("link", { name: "Polymarket’s market" }).getAttribute("href"),
    ).toBe(cancelled.polymarket.page_url);
    expect(document.querySelector(".gap-line")?.getAttribute("style")).toContain("35fr");
  });

  it("shows how the demo's two markets settled the same question", () => {
    render(<Evidence deployments={[demo]} />);
    const [named, first] = within(
      screen.getByRole("group", { name: "The same question on First Print" }),
    ).getAllByRole("listitem");
    expect(named?.textContent).toMatch(/^VOIDLabel\(ADV\).*every stake went back/);
    expect(first?.textContent).toMatch(/^YESFirstPrint.*4\.3%, so YES was paid/);
    expect(within(named!).getByRole("link").getAttribute("href")).toBe(
      `https://stellar.expert/explorer/testnet/tx/${"a".repeat(64)}`,
    );
  });

  it("claims no replay when the build has no run of it", () => {
    render(<Evidence deployments={[{ ...demo, markets: demo.markets.slice(0, 1) }]} />);
    expect(screen.queryByRole("group", { name: "The same question on First Print" })).toBeNull();
  });
});

describe("Rules", () => {
  it("puts each rule next to what follows it and the policy that says the same", () => {
    render(<Rules />);
    const rows = within(document.querySelector(".sentences") as HTMLElement)
      .getAllByRole("listitem")
      .map((li) => li.textContent);
    expect(rows).toHaveLength(6);
    expect(rows[0]).toMatch(
      /^Trillions of dollars.*producer price index.*specify whether first-published, interim, or final data should be used.*AsOf\(date\), or else FirstPrint or a later Label$/,
    );
    expect(rows[1]).toMatch(
      /^\$2\.19 trillion.*continue to use the previously reported \(unrevised\) CPI.*FirstPrint$/,
    );
    expect(rows[1]).toContain(
      "A fund that tracks them is already a token on Stellar mainnet: WisdomTree TIPS Digital Fund, with 285 approved accounts.",
    );
    const fund = screen.getByRole("link", { name: "WisdomTree TIPS Digital Fund" });
    expect(fund.getAttribute("href")).toBe(
      "https://stellar.expert/explorer/public/asset/TIPS-GAJ4KSYLVBJKQ4UBPKJJXPYWVIRZWVTIYRMHBXTHGCDS4XJXXYEUALVD",
    );
    expect(rows[2]).toMatch(
      /^98\.8%of everything traded on Kalshi: 268\.5 billion contracts on sports.*“Revisions to the Underlying made after Expiration will not be accounted for.*AsOf\(date\), with the contract’s end as the date$/,
    );
    expect(rows[3]).toMatch(
      /^\$3\.8 billiontraded on Polymarket, which pays out on chain\. Of its 600 largest events of the past year, 140 say if a later.*“Revisions to officially declared final scores.*AsOf\(date\), with the settlement as the date$/,
    );
    expect(rows[4]).toMatch(
      /^67 of 73index names.*Non-revised Consumer Price Index” is one index.*-Revised Consumer Price Index” is another/,
    );
    expect(rows[5]).toMatch(
      /^14\.6 millioncontracts on 206 Kalshi GDP markets.*Advance Estimate.*Label\(ADV\)$/,
    );
    expect(screen.getByText("None of these contracts use First Print.")).toBeTruthy();
  });

  it("shows both readings of the bond clause, each linked to its paragraph in the judgment", () => {
    render(<Rules />);
    const card = within(screen.getByRole("article", { name: "Argentina’s GDP-linked bonds" }));
    expect(card.getByRole("heading").textContent).toContain("2.93%");
    const side = (name: RegExp) => card.getByText(name).closest(".side") as HTMLElement;
    const argentina = side(/^Argentina’s reading/);
    expect(argentina.textContent).toMatch(/3\.22%NONothing owed/);
    expect(within(argentina).getByRole("link").getAttribute("href")).toMatch(
      /ewca\/civ\/2024\/641#para_43$/,
    );
    const courts = side(/^The courts’ reading/);
    expect(courts.textContent).toMatch(/1\.26%YESAbout €1\.33 billion, plus interest/);
    expect(within(courts).getByRole("link").getAttribute("href")).toMatch(
      /ewhc\/comm\/2023\/711#para_252$/,
    );
    expect(card.getByRole("link", { name: "[2023] EWHC 711 (Comm)" })).toBeTruthy();
  });
});

describe("Feed", () => {
  const read = () => document.querySelector(".feed-read")!.textContent;

  it("groups the answers by quarter and leaves repeats out", () => {
    const quarters = feedQuarters([
      { round: 1, answer: "3.0", updated_at: "" },
      { round: 2, answer: "3.0", updated_at: "" },
      {
        round: 3,
        answer: "3.3",
        updated_at: "",
        change: "revision",
        period: 20252,
        label: "SECOND",
      },
      {
        round: 4,
        answer: "4.3",
        updated_at: "",
        change: "new quarter",
        period: 20253,
        label: "INITIAL",
      },
      { round: 5, answer: "4.3", updated_at: "" },
    ]);
    expect(quarters.map((q) => [q.period, q.answers.map((a) => a.round)])).toEqual([
      [20252, [1, 3]],
      [20253, [4]],
    ]);
  });

  it("counts new quarters and revisions, and starts on the latest answer", () => {
    render(<Feed />);
    expect(
      screen.getByText(/has changed its answer 14 times since Aug 23, 2025/).textContent,
    ).toMatch(/new quarter 5 times\. The other 9 times/);
    expect(document.querySelectorAll(".feed-bar.is-revision")).toHaveLength(9);
    expect(read()).toMatch(
      /The feed says4\.3 updated Nov 25, 2026, 13:32 UTC.*It doesn’t sayQ3 2026, second estimate BEA had revised the 3\.4/,
    );
  });

  it("says what each answer was on hover and with the slider", () => {
    render(<Feed />);
    const slider = screen.getByRole<HTMLInputElement>("slider", {
      name: /^The feed’s answers in order/,
    });
    const bar = (answer: string) => screen.getByText(answer, { selector: ".feed-bar span" });
    expect(slider.value).toBe(slider.max);
    fireEvent.pointerEnter(bar("3.4"));
    expect(read()).toMatch(
      /3\.4 updated Oct 29, 2026.*Q3 2026, advance estimate BEA had published a new quarter/,
    );
    expect(slider.getAttribute("aria-valuetext")).toBe(
      "The feed says 3.4, updated Oct 29, 2026, 12:33 UTC. It doesn’t say Q3 2026, advance estimate. BEA had published a new quarter.",
    );
    fireEvent.change(slider, { target: { value: slider.max } });
    expect(read()).toContain("4.3 updated Nov 25, 2026");
    fireEvent.pointerEnter(bar("3.0"));
    expect(read()).toMatch(/Q2 2025 This was the feed’s first answer/);
    expect(slider.value).toBe("0");
    expect(document.querySelectorAll(".feed-bar.is-chosen")).toHaveLength(1);
  });

  it("names the round that repeated an old figure when the cancelled one was due, and lists every round", () => {
    render(<Feed />);
    expect(
      screen.getByText(
        /Round 5 came on Oct 30, 2025, 12:34 UTC.*sent the quarter before’s 3\.8 again/,
      ),
    ).toBeTruthy();
    const rows = within(
      screen.getByRole("region", { name: "Every round of the feed", hidden: true }),
    ).getAllByRole("row", { hidden: true });
    expect(rows).toHaveLength(FEED.rounds.length + 1);
    expect(rows[5]?.textContent).toBe("53.8Oct 30, 2025, 12:34 UTCThe same answer again");
  });
});
