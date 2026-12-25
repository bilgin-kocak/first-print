import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ACCOUNT_ROLES,
  DeploymentFile,
  Keys,
  writeNetwork,
  type MarketRecord,
} from "@first-print/chain";
import type { FakeChain } from "@first-print/chain/testing";
import { SERIES, sha256Hex, type OfficialPosting } from "@first-print/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  proposePayems,
  proposeRelease,
  repoRoot,
  settleAll,
  settleAndClaim,
  type DownloadedPdf,
  type OpsContext,
} from "../src/index";
import { FakeHorizon, HORIZON, postingRecord } from "./fake-horizon";

const held = vi.hoisted(() => ({ chain: undefined as unknown as FakeChain }));
vi.mock("@first-print/chain", async (original) => {
  const actual = await original<typeof import("@first-print/chain")>();
  const { FakeChain } = await import("@first-print/chain/testing");
  held.chain = new FakeChain();
  return { ...actual, ...held.chain.functions(actual.ContractCallError) };
});

const root = repoRoot();
const keys = Keys.fromEnv({ requireMaster: true }, { FP_MASTER_SEED: "01".repeat(32) });
const XLM = 10_000_000n;
const YES = { tag: "Resolved", values: [{ tag: "Yes", values: undefined }] } as const;
const NO = { tag: "Resolved", values: [{ tag: "No", values: undefined }] } as const;
const VOID = { tag: "Void", values: undefined } as const;

let dir: string;
let lines: string[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "fp-ops-"));
  lines = [];
  held.chain.reset();
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** A run of ours: it knows what the deployment file on disk says, and nothing else. */
const run = (name = "live.json"): OpsContext => {
  const path = join(dir, name);
  if (!DeploymentFile.exists(path)) {
    const file = DeploymentFile.create(path, {
      kind: "rehearsal",
      network: "testnet",
      network_passphrase: "test",
      rpc_url: "https://rpc.test",
      key_source: "master-seed",
      accounts: Object.fromEntries(ACCOUNT_ROLES.map((r) => [r, keys.publicKey(r)])),
      contracts: {
        oracle: {
          id: "C".padEnd(56, "A"),
          deploy_tx: "o",
          challenge_window: 3600,
          bond_amount: "0",
          as_of_grace: 0,
        },
        market: { id: "CMARKET", deploy_tx: "m" },
      },
    });
    file.data.markets = [0, 1].map((id) => ({
      name: `m${id}`,
      id,
      bets: [
        { role: "bettor-yes", side: "Yes", amount: String(120n * XLM), tx: "a" },
        { role: "bettor-no", side: "No", amount: String(80n * XLM), tx: "b" },
      ],
      claims: [],
    })) as unknown as MarketRecord[];
    file.save();
  }
  return {
    file: DeploymentFile.load(path),
    net: writeNetwork({ WRITE_NETWORK: "testnet" }),
    keys,
    horizon: HORIZON,
    root,
    log: (l) => lines.push(l),
  };
};
const openBoth = () => {
  for (const id of [0, 1])
    held.chain.open(id, [
      { user: keys.publicKey("bettor-yes"), yes: 120n * XLM },
      { user: keys.publicKey("bettor-no"), no: 80n * XLM },
    ]);
};
const saved = (name = "live.json") => DeploymentFile.load(join(dir, name)).data;

describe("settling our markets", () => {
  it("claims for the winner, and for everybody when the market is void", async () => {
    openBoth();
    held.chain.outcomes.set(0n, { state: NO });
    held.chain.outcomes.set(1n, { state: VOID });
    const ctx = run();
    await settleAll(ctx, ctx.file.data.markets);
    const [a, b] = saved().markets;
    expect(a!.settle!.tx).toBe("tx0");
    expect(a!.claims).toEqual([{ role: "bettor-no", amount: String(200n * XLM), tx: "tx1" }]);
    expect(b!.claims.map((c) => [c.role, c.amount])).toEqual([
      ["bettor-yes", String(120n * XLM)],
      ["bettor-no", String(80n * XLM)],
    ]);
    expect(saved().txs.map((t) => t.hash)).toEqual(["tx0", "tx1", "tx2", "tx3", "tx4"]);
  });

  const EVERY = [
    "settle market #0",
    "claim market #0 for bettor-yes",
    "claim market #0 for bettor-no",
    "settle market #1",
    "claim market #1 for bettor-yes",
  ];

  it.each(EVERY.map((label, place) => ({ label, place })))(
    "finishes in the next run when the answer to '$label' gets lost",
    async ({ place }) => {
      held.chain.outcomes.set(0n, { state: VOID });
      held.chain.outcomes.set(1n, { state: YES });
      openBoth();
      const undisturbed = run("undisturbed.json");
      await settleAll(undisturbed, undisturbed.file.data.markets);
      expect(held.chain.sent).toEqual(EVERY);

      held.chain.sent = [];
      openBoth();
      held.chain.losesAnswerTo = place;
      const first = run();
      await expect(settleAll(first, first.file.data.markets)).rejects.toThrow(
        /^market #\d: socket hang up$/,
      );
      held.chain.losesAnswerTo = undefined;
      const next = run();
      await settleAll(next, next.file.data.markets);

      // Nothing was sent twice, and the file ends up with the same results.
      expect([...held.chain.sent].sort()).toEqual([...EVERY].sort());
      const results = (name: string) =>
        saved(name).markets.map((m) => ({
          state: m.settle!.state,
          claims: m.claims.map((c) => [c.role, c.amount]),
        }));
      expect(results("live.json")).toEqual(results("undisturbed.json"));
      const label = (hash: string | undefined) => held.chain.sent[Number(hash!.slice(2))];
      for (const m of saved().markets) {
        expect(label(m.settle!.tx)).toBe(`settle market #${m.id}`);
        for (const c of m.claims) expect(label(c.tx)).toBe(`claim market #${m.id} for ${c.role}`);
      }
    },
  );

  it("never writes a market down as open because a node was behind, and still pays its winner", async () => {
    vi.useFakeTimers();
    openBoth();
    held.chain.outcomes.set(0n, { state: YES });
    const settle = async (ctx: OpsContext) => {
      const done = settleAndClaim(ctx, ctx.file.data.markets[0]!).then(
        () => "done",
        (e: Error) => e.message,
      );
      await vi.runAllTimersAsync();
      return done;
    };
    held.chain.behind = 1_000;
    expect(await settle(run())).toContain("still answers from before it");
    expect(saved().markets[0]).toMatchObject({ claims: [] });
    expect(saved().markets[0]!.settle).toBeUndefined();

    held.chain.behind = 0;
    expect(await settle(run())).toBe("done");
    expect(held.chain.sent).toEqual(["settle market #0", "claim market #0 for bettor-yes"]);
    expect(saved().markets[0]).toMatchObject({
      settle: { tx: "tx0" },
      claims: [{ role: "bettor-yes", tx: "tx1" }],
    });
  });

  it("goes on with the other markets when one fails", async () => {
    openBoth();
    held.chain.markets.delete(0n);
    held.chain.outcomes.set(1n, { state: YES });
    const ctx = run();
    await expect(settleAll(ctx, ctx.file.data.markets)).rejects.toThrow(
      "market #0: market: MarketNotFound",
    );
    expect(saved().markets[1]!.claims).toHaveLength(1);
  });

  it("writes down what somebody else settled", async () => {
    openBoth();
    held.chain.submit("their settle", () => held.chain.outcomes.set(0n, { state: YES }));
    held.chain.markets.get(0n)!.state = YES;
    const ctx = run();
    await settleAndClaim(ctx, ctx.file.data.markets[0]!);
    expect(held.chain.sent).toEqual(["their settle", "claim market #0 for bettor-yes"]);
    expect(saved().markets[0]!.settle!.state).toContain("Yes");
  });

  it("goes on when somebody settles the market just before we do, or a node shows that late", async () => {
    vi.useFakeTimers();
    openBoth();
    held.chain.outcomes.set(0n, { state: YES });
    held.chain.markets.get(0n)!.state = YES;
    // Our first look, and one after the contract's AlreadySettled, still show an open market.
    held.chain.behind = 2;
    const ctx = run();
    const done = settleAndClaim(ctx, ctx.file.data.markets[0]!);
    await vi.runAllTimersAsync();
    await done;
    expect(held.chain.sent).toEqual(["claim market #0 for bettor-yes"]);
    expect(saved().markets[0]).toMatchObject({
      settle: { state: JSON.stringify({ tag: "Resolved", values: [{ tag: "Yes" }] }) },
      claims: [{ role: "bettor-yes", tx: "tx0" }],
    });
    expect(lines[0]).toContain("transaction unknown");
  });

  it("closes a market whose transactions the network has forgotten", async () => {
    openBoth();
    held.chain.outcomes.set(0n, { state: VOID });
    await settleAndClaim(run(), run().file.data.markets[0]!);
    const name = "restored.json"; // an older copy of the file, from before the market settled
    held.chain.forgetful = true;
    const ctx = run(name);
    await settleAndClaim(ctx, ctx.file.data.markets[0]!);
    expect(held.chain.sent).toHaveLength(3);
    const m = saved(name).markets[0]!;
    expect(m.settle).toEqual({ state: '{"tag":"Void"}', answer: '{"tag":"NotAsked"}' });
    expect(m.claims).toEqual([
      { role: "bettor-yes", amount: String(120n * XLM) },
      { role: "bettor-no", amount: String(80n * XLM) },
    ]);
  });

  it("asks again until the contract is ready, or gives up at the given time", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-12-28T11:59:00Z") });
    openBoth();
    held.chain.outcomes.set(0n, { state: VOID, from: Date.parse("2026-12-28T12:00:00Z") });
    const ctx = run();
    await settleAndClaim(ctx, ctx.file.data.markets[0]!);
    await settleAndClaim(ctx, ctx.file.data.markets[1]!);
    expect(held.chain.sent).toEqual([]);
    expect(lines).toEqual([
      "market #0: not ready to settle yet (NotReady)",
      "market #1: not ready to settle yet (NotReady)",
    ]);

    const waiting = settleAll(ctx, ctx.file.data.markets, Date.now() + 120_000);
    await vi.advanceTimersByTimeAsync(180_000);
    await waiting;
    expect(saved().markets.map((m) => m.claims.length)).toEqual([2, 0]);
  });
});

describe("putting an attested-only figure on the oracle", () => {
  const { entries } = JSON.parse(readFileSync(join(root, "fixtures/labor/index.json"), "utf8")) as {
    entries: Array<{
      file: string;
      label: string;
      period: number;
      released_at_unix: number;
      url: string;
      sha256: string;
    }>;
  };
  const e = entries[0]!;
  const doc = {
    label: e.label,
    period: e.period,
    csv: readFileSync(join(root, "fixtures/labor", e.file), "utf8"),
    releasedAt: e.released_at_unix,
    sourceUrl: e.url,
  };

  it("writes the version down once, also in a run after the one whose answer got lost", async () => {
    await proposePayems(run("undisturbed.json"), doc);
    held.chain.reset();
    held.chain.losesAnswerTo = 0;
    await expect(proposePayems(run(), doc)).rejects.toThrow("socket hang up");
    expect(saved().vintages).toEqual([]);
    for (let i = 0; i < 2; i++) await proposePayems(run(), doc);
    expect(held.chain.sent).toHaveLength(1);
    expect(saved().vintages).toEqual(saved("undisturbed.json").vintages);
    expect(saved().vintages).toMatchObject([
      { label: "FIRST", attempt: 0, value: "147", doc_sha256: e.sha256, propose_tx: "tx0" },
    ]);
    expect(saved().txs.map((t) => t.hash)).toEqual(["tx0"]);
  });

  it("refuses to invent the transaction when the network has forgotten it", async () => {
    await proposePayems(run("lost.json"), doc);
    held.chain.forgetful = true;
    await expect(proposePayems(run(), doc)).rejects.toThrow(
      /is on the oracle, but not in .*live\.json, and the network has forgotten its transaction/,
    );
    expect(saved().vintages).toEqual([]);
  });

  it("refuses a version that the oracle holds with another document or another reading of it", async () => {
    await proposePayems(run(), doc);
    const [v] = held.chain.periods.get(`US_PAYEMS_CHG ${e.period}`)!.vintages;
    v!.input.value = 146n;
    await expect(proposePayems(run(), doc)).rejects.toThrow(
      "already holds another reading of this document",
    );
    v!.input.doc_sha256 = new Uint8Array(32);
    await expect(proposePayems(run(), doc)).rejects.toThrow("already holds a different document");
  });

  it("doesn't put back a figure that was thrown out after a challenge, but does record a corrected one", async () => {
    await proposePayems(run(), doc);
    const { vintages } = held.chain.periods.get(`US_PAYEMS_CHG ${e.period}`)!;
    vintages[0]!.status = { tag: "Voided", values: undefined };
    await expect(proposePayems(run(), doc)).rejects.toThrow(
      `US_PAYEMS_CHG ${e.period} FIRST: this figure was thrown out after a challenge`,
    );
    expect(held.chain.sent).toHaveLength(1);

    // The reading that was thrown out was another one, so this one is new.
    vintages[0]!.input.value = 146n;
    await proposePayems(run(), doc);
    expect(vintages.map((v) => [v.attempt, v.input.value])).toEqual([
      [0, 146n],
      [1, 147n],
    ]);
    expect(saved().vintages.map((v) => [v.attempt, v.propose_tx])).toEqual([
      [0, "tx0"],
      [1, "tx1"],
    ]);
  });

  it("refuses an archive page of another day than the release", async () => {
    await expect(
      proposePayems(run(), { ...doc, releasedAt: doc.releasedAt + 86_400 }),
    ).rejects.toThrow("it is of 2025-07-03, another day than the release");
    expect(held.chain.sent).toEqual([]);
  });
});

describe("putting a GDP release on the oracle", () => {
  const bytes = new Uint8Array(readFileSync(join(root, "fixtures/bea/gdp3q26-adv.pdf")));
  const url = "https://www.bea.gov/sites/default/files/2026-10/gdp3q26-adv.pdf";
  const pdf = { url, bytes, sha256: sha256Hex(bytes) } as DownloadedPdf;
  const { postings } = JSON.parse(
    readFileSync(join(root, "fixtures/commerce/postings.json"), "utf8"),
  ) as { postings: OfficialPosting[] };
  const posting = postings.find((p) => p.memo_hex === pdf.sha256)!;
  const [GDP, PCE] = [SERIES.US_REAL_GDP_SAAR.id, SERIES.US_PCE_PRICES_SAAR.id];

  beforeEach(() => vi.stubGlobal("fetch", new FakeHorizon([postingRecord(posting)]).fetch()));
  const withPrices = () => {
    const ctx = run();
    ctx.file.data.series = [GDP, PCE].map((id) => ({ id, unit: "", scale: 1, labels: [] }));
    ctx.file.save();
    return ctx;
  };

  it("records growth alone on an oracle without a price series", async () => {
    await proposeRelease(run(), posting, pdf);
    expect(saved().vintages).toMatchObject([
      {
        series: GDP,
        period: 20263,
        label: "ADV",
        value: "34",
        commerce_tx: posting.tx_hash,
        source_url: url,
        propose_tx: "tx0",
      },
    ]);
  });

  it("records growth whatever happens to the prices, and only the prices the next time", async () => {
    held.chain.periods.set(`${PCE} 20263`, {
      skipped: [],
      vintages: [
        { input: { label: "ADV", doc_sha256: new Uint8Array(32) }, status: { tag: "Final" } },
      ] as never,
    });
    await expect(proposeRelease(withPrices(), posting, pdf)).rejects.toThrow(
      `growth is recorded, PCE prices aren't: refused: ${PCE} 20263 ADV already holds a different document`,
    );
    expect(saved().vintages.map((v) => v.series)).toEqual([GDP]);

    held.chain.periods.delete(`${PCE} 20263`);
    await proposeRelease(run(), posting, pdf);
    expect(held.chain.sent).toEqual([`propose ${GDP} 20263 ADV`, `propose ${PCE} 20263 ADV`]);
    expect(saved().vintages.map((v) => v.series)).toEqual([GDP, PCE]);
  });
});
