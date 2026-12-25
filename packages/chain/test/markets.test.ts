import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeploymentFile, Keys, openMarket, writeNetwork, type MarketSpec } from "../src";
import { FakeChain } from "./fake-chain";

const held = vi.hoisted(() => ({ chain: undefined as unknown as FakeChain }));
const functions = vi.hoisted(() => async () => {
  const { FakeChain } = await import("./fake-chain");
  const { ContractCallError } = await vi.importActual<typeof import("../src/tx")>("../src/tx");
  held.chain ??= new FakeChain();
  return held.chain.functions(ContractCallError);
});
vi.mock("../src/tx", async (original) => {
  const { read, send } = await functions();
  return { ...(await original<typeof import("../src/tx")>()), read, send };
});
vi.mock("../src/clients", async (original) => {
  const { marketClient, oracleClient } = await functions();
  return { ...(await original<typeof import("../src/clients")>()), marketClient, oracleClient };
});
vi.mock("../src/events", async () => ({ eventTx: (await functions()).eventTx }));

const keys = Keys.fromEnv({ requireMaster: true }, { FP_MASTER_SEED: "02".repeat(32) });
const net = writeNetwork({ WRITE_NETWORK: "testnet" });
const XLM = 10_000_000n;
const spec: MarketSpec = {
  name: "growth",
  question: "Was Q3 2026 real GDP growth above 4.0%?",
  series: "US_REAL_GDP_SAAR",
  period: 20263,
  policy: { tag: "Label", values: ["SECOND"] },
  cmp: "Gt",
  threshold: 40n,
  scale: 1,
  bettingClosesAt: 1_800_000_000n,
  resolveBy: 1_800_086_400n,
  bets: [
    { role: "bettor-yes", side: "Yes", amount: 120n * XLM },
    { role: "bettor-no", side: "No", amount: 80n * XLM },
  ],
};
const EVERY = [
  "create market growth",
  "bet bettor-yes Yes on growth",
  "bet bettor-no No on growth",
];

let dir: string;
let lines: string[];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "fp-stack-"));
  lines = [];
  held.chain.reset();
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** A run of ours: it knows what the deployment file on disk says, and nothing else. */
const run = (over: Partial<MarketSpec> = {}) => {
  const path = join(dir, "demo.json");
  if (!DeploymentFile.exists(path)) {
    DeploymentFile.create(path, {
      kind: "demo",
      network: "testnet",
      network_passphrase: net.passphrase,
      rpc_url: net.rpcUrl,
      key_source: "master-seed",
      accounts: {},
      contracts: {
        oracle: {
          id: "CORACLE",
          deploy_tx: "o",
          challenge_window: 30,
          bond_amount: "0",
          as_of_grace: 0,
        },
        market: { id: "CMARKET", deploy_tx: "m" },
      },
    });
  }
  return openMarket({
    net,
    keys,
    file: DeploymentFile.load(path),
    spec: { ...spec, ...over },
    log: (l) => lines.push(l),
  });
};
const saved = () => DeploymentFile.load(join(dir, "demo.json")).data;
const label = (hash: string) => held.chain.sent[Number(hash.slice(2))];

describe("opening a market", () => {
  it("creates it and places both bets, once", async () => {
    const m = await run();
    expect(held.chain.sent).toEqual(EVERY);
    expect(m).toMatchObject({ id: 0, policy: "Label(SECOND)", threshold: "40", create_tx: "tx0" });
    expect(m.bets.map((b) => [b.role, b.side, b.amount, b.tx])).toEqual([
      ["bettor-yes", "Yes", String(120n * XLM), "tx1"],
      ["bettor-no", "No", String(80n * XLM), "tx2"],
    ]);
    expect(saved().txs.map((t) => t.hash)).toEqual(["tx0", "tx1", "tx2"]);

    expect(await run()).toEqual(m);
    expect(held.chain.sent).toHaveLength(3);
  });

  it.each(EVERY.map((step, place) => ({ step, place })))(
    "sends nothing twice after the answer to '$step' got lost",
    async ({ place }) => {
      held.chain.losesAnswerTo = place;
      await expect(run()).rejects.toThrow("socket hang up");
      held.chain.losesAnswerTo = undefined;
      // The bet beside a lost one is on file, not only on chain.
      expect(saved().markets[0]?.bets.map((b) => label(b.tx))).toEqual(
        place === 0 ? undefined : [EVERY[3 - place]],
      );

      const m = await run();
      expect([...held.chain.sent].sort()).toEqual([...EVERY].sort());
      expect([m.create_tx, ...m.bets.map((b) => b.tx)].map(label)).toEqual(EVERY);
      expect(held.chain.markets.get(0n)).toMatchObject({
        yes_pool: 120n * XLM,
        no_pool: 80n * XLM,
      });
      expect(saved().markets).toEqual([m]);
      expect(new Set(saved().txs.map((t) => t.hash)).size).toBe(3);
    },
  );

  it("stops when the network has forgotten the transaction, instead of sending it again", async () => {
    held.chain.losesAnswerTo = 1;
    await expect(run()).rejects.toThrow("socket hang up");
    held.chain.forgetful = true;
    await expect(run()).rejects.toThrow(
      "bet bettor-yes Yes on growth: it's on chain already, but the network has forgotten the transaction",
    );
    expect(held.chain.sent).toHaveLength(3);
  });

  it("takes neither somebody else's market for its own, nor one of its own on other terms", async () => {
    await run({ name: "other question", threshold: 30n, bets: [] });
    const { terms } = held.chain.markets.get(0n)!;
    held.chain.open(1, [], "GSOMEBODY", { ...terms, threshold: 40n });
    held.chain.open(2, [], keys.publicKey("admin"), { ...terms, threshold: 41n });
    const m = await run();
    expect(m.id).toBe(3);
    expect(held.chain.sent).toContain("create market growth");
  });

  it("creates a second market on the same terms instead of taking the first for it", async () => {
    await run();
    expect((await run({ name: "growth again" })).id).toBe(1);
    expect(saved().markets.map((m) => m.name)).toEqual(["growth", "growth again"]);
  });

  it.each([
    { side: "on the other side", yes: 0n, no: 5n * XLM },
    { side: "of another amount", yes: 5n * XLM, no: 0n },
  ])("refuses to add to a stake $side", async ({ yes, no }) => {
    const m = await run({ bets: [] });
    const who = keys.publicKey("bettor-yes");
    held.chain.positions.set(`${m.id} ${who}`, { yes, no, claimed: false });
    await expect(run()).rejects.toThrow(
      "bet bettor-yes Yes on growth: bettor-yes has another stake there already",
    );
    // The other bet has nothing to do with that.
    expect(saved().markets[0]!.bets.map((b) => b.role)).toEqual(["bettor-no"]);
  });
});
