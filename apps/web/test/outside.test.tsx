import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Outside } from "../src/components/Outside";
import type { Deployment, HedgeRecord } from "../src/data";

const chain = vi.hoisted(() => ({
  readFeed: vi.fn<(d: unknown, name: string) => Promise<bigint | undefined>>(),
}));
vi.mock("../src/chain", async (importOriginal) => ({ ...(await importOriginal<object>()), ...chain }));

const TENTH = 10n ** 13n;
const market = (id: number, asset: string, status: string, tenths: bigint, winner: string): HedgeRecord["markets"][number] => ({
  id,
  asset,
  create_tx: "1".repeat(64),
  stakes: [
    { role: "bettor-yes", side: "Yes", amount: "500000000", tx: "2".repeat(64) },
    { role: "bettor-no", side: "No", amount: "500000000", tx: "3".repeat(64) },
  ],
  resolve: { status, price: (tenths * TENTH).toString(), tx: "4".repeat(64) },
  claims: [{ role: winner, amount: "1000000000", tx: "5".repeat(64) }],
});
const deployment: Deployment = {
  file: "testnet.json",
  kind: "demo",
  network: "testnet",
  network_passphrase: "Test SDF Network ; September 2015",
  rpc_url: "https://rpc.test",
  created_at: "2026-12-24T20:10:00Z",
  updated_at: "2026-12-24T20:16:00Z",
  accounts: {},
  contracts: { feed: { id: "CDEMOFEED", deploy_tx: "d", series: "US_REAL_GDP_SAAR" } },
  vintages: [],
  markets: [],
  hedge: {
    guard: { id: "CGUARD", deploy_tx: "d" },
    market: { id: "CMARKET", deploy_tx: "d" },
    threshold: (40n * TENTH).toString(),
    markets: [market(0, "20263_FIRST_PRINT", "ResolvedNo", 34n, "bettor-no"), market(1, "20263_SECOND", "ResolvedYes", 43n, "bettor-yes")],
  },
};

beforeEach(() => {
  chain.readFeed.mockImplementation(async (_d, name) => (name === "20263_SECOND" ? 43n : 34n) * TENTH);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Outside", () => {
  it("shows one question settling both ways on what the feed answers", async () => {
    render(<Outside deployments={[deployment]} />);
    const [first, second] = [0, 1].map((id) => screen.getByRole("article", { name: `Stellar Hedge market ${id}` }));
    expect(within(first!).getByText("NO")).toBeTruthy();
    expect(within(first!).getByRole("heading").textContent).toBe("Was Q3 2026 real GDP growth above 4.0%? (first print)");
    // What the run recorded, until the feed has answered again.
    expect(within(first!).getByText("The feed answered 3.4, so NO won.")).toBeTruthy();
    expect(await within(first!).findByText("The feed answered 3.4, so NO won. Asked again just now, it says the same.")).toBeTruthy();
    expect(within(second!).getByText("YES")).toBeTruthy();
    expect(within(second!).getByRole("heading").textContent).toBe("Was Q3 2026 real GDP growth above 4.0%? (second estimate)");
    expect(within(second!).getByText(/^The feed answered 4\.3, so YES won\./)).toBeTruthy();
    expect(within(second!).getByText("20263_SECOND")).toBeTruthy();
    expect(within(second!).getByText("bettor-yes claimed 100 XLM").getAttribute("href")).toBe(`https://stellar.expert/explorer/testnet/tx/${"5".repeat(64)}`);
    expect(chain.readFeed.mock.calls.map((c) => c[1])).toEqual(["20263_FIRST_PRINT", "20263_SECOND"]);
  });

  it("says whose market it is, that the author isn't involved, and links both sides", () => {
    render(<Outside deployments={[deployment]} />);
    expect(screen.getByText(/Stellar Hedge’s author isn’t involved in First Print\. We ran our own copy/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Stellar Hedge" }).getAttribute("href")).toBe("https://rajatwasan.github.io/predict-stellar/");
    expect(screen.getByRole("link", { name: "Our copy of its market" }).getAttribute("href")).toMatch(/contract\/CMARKET$/);
    expect(screen.getByRole("link", { name: "Feed contract" }).getAttribute("href")).toMatch(/contract\/CDEMOFEED$/);
  });

  it("offers the live oracle's feed once there is one", () => {
    const live: Deployment = {
      ...deployment,
      kind: "live",
      hedge: undefined,
      accounts: { admin: "GADMIN" },
      contracts: { feed: { id: "CLIVEFEED", deploy_tx: "d", series: "US_REAL_GDP_SAAR" } },
    };
    render(<Outside deployments={[live, deployment]} />);
    expect(screen.getByRole("link", { name: "Feed contract" }).getAttribute("href")).toMatch(/contract\/CLIVEFEED$/);
    expect(screen.getByLabelText("Ask the live feed from a terminal").textContent).toBe(
      [
        "stellar contract invoke --network testnet --send=no \\",
        "  --id CLIVEFEED \\",
        "  --source-account GADMIN \\",
        `  -- lastprice --asset '{"Other":"20263_SECOND"}'`,
      ].join("\n"),
    );
  });

  it("keeps to what the feed told the market, whatever it says now", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const now = [
      [async () => 35n * TENTH, "Asked again just now, it says 3.5."],
      [async () => undefined, "Asked again just now, it has no price."],
      [async () => Promise.reject(new Error("rpc down")), "It couldn’t be asked again just now: the network gave no clear answer."],
    ] as const;
    for (const [answer, text] of now) {
      chain.readFeed.mockImplementation(answer);
      render(<Outside deployments={[deployment]} />);
      expect(await screen.findByText(`The feed answered 3.4, so NO won. ${text}`)).toBeTruthy();
      cleanup();
    }
  });

  it("says everyone gets their stake back when there was no price in time", () => {
    const [m] = deployment.hedge!.markets;
    const voided = { ...deployment, hedge: { ...deployment.hedge!, markets: [{ ...m!, resolve: { ...m!.resolve!, status: "Void" } }] } };
    render(<Outside deployments={[voided]} />);
    expect(screen.getByText("VOID")).toBeTruthy();
    expect(screen.getByText("The feed had no price in time, so everyone gets their stake back.")).toBeTruthy();
  });

  it("is left out of a deployment without that market", () => {
    const { container } = render(<Outside deployments={[{ ...deployment, hedge: undefined }]} />);
    expect(container.childElementCount).toBe(0);
  });
});
