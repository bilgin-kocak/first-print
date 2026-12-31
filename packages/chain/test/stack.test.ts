/**
 * Setting up a stack, on contracts in memory: what each step sends and keeps on file, and that a
 * rerun goes on where the last run stopped.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Terms as AidTerms } from "@first-print/bindings/aid";
import type { Terms } from "@first-print/bindings/cover";
import type { Resolution } from "@first-print/bindings/oracle";
import { SERIES, bytesToHex, sha256Hex } from "@first-print/core";
import type { Keypair } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ContractCallError,
  DEMO_PARAMS,
  DeploymentFile,
  Keys,
  buyCover,
  deployAid,
  deployCover,
  deployFeed,
  deployStack,
  deployWitness,
  issueNote,
  openAid,
  openCover,
  openSwap,
  payAid,
  payNote,
  settleCover,
  settleCovers,
  settleSwap,
  writeNetwork,
  type AidSpec,
  type CoverSpec,
  type NoteSpec,
  type SwapSpec,
} from "../src";
import type { FakeChain } from "./fake-chain";

interface Held {
  chain: FakeChain;
  /** Our contracts, with the ids C0, C1 and so on: their code and what the constructor was given. */
  deployed: Array<{ kind: string; code: string; args: unknown }>;
  /** Who signed each call besides its sender. */
  cosigners: Record<string, string[]>;
  /** What the note or the swap has paid, and what is still in it afterwards. */
  paid?: bigint;
  left: bigint;
}
const held = vi.hoisted(() => ({ deployed: [], cosigners: {}, left: 0n }) as unknown as Held);
const functions = vi.hoisted(() => async () => {
  const { FakeChain } = await import("./fake-chain");
  const { ContractCallError } = await vi.importActual<typeof import("../src/tx")>("../src/tx");
  held.chain ??= new FakeChain();
  return held.chain.functions(ContractCallError);
});
vi.mock("../src/tx", async (original) => {
  const { read, send } = await functions();
  return {
    ...(await original<typeof import("../src/tx")>()),
    read,
    send: (net: unknown, label: string, call: () => unknown, cosigners: Keypair[] = []) => {
      held.cosigners[label] = cosigners.map((kp) => kp.publicKey());
      return send(net, label, call);
    },
    ensureNativeSac: async () => ({ id: "CNATIVE" }),
    uploadWasm: async (net: unknown, _: Keypair, code: Uint8Array, label: string) => ({
      wasmHash: sha256Hex(code),
      record: (await send(net, label, () => undefined)).record,
    }),
    deployContract: async (net: unknown, label: string, call: () => unknown) => {
      const { record, result: id } = await send(net, label, call);
      return { id, record };
    },
  };
});
vi.mock("../src/clients", async (original) => {
  const { marketClient, oracleClient, coverClient, aidClient } = await functions();
  const deployed = (kind: string, args: unknown, options: { wasmHash: string }) => () =>
    `C${held.deployed.push({ kind, code: options.wasmHash, args }) - 1}`;
  const contract = (kind: string) => ({
    deploy: (args: unknown, options: { wasmHash: string }) => deployed(kind, args, options),
  });
  const pays = (amount: bigint) => () => () => (held.paid = amount);
  return {
    ...(await original<typeof import("../src/clients")>()),
    marketClient,
    oracleClient,
    coverClient,
    aidClient,
    OracleClient: contract("oracle"),
    MarketClient: contract("market"),
    FeedClient: contract("feed"),
    NoteClient: contract("note"),
    SwapClient: {
      deploy: (options: { wasmHash: string }) => deployed("swap", undefined, options),
    },
    CoverClient: {
      deploy: (options: { wasmHash: string }) => deployed("cover", undefined, options),
    },
    AidClient: {
      deploy: (options: { wasmHash: string }) => deployed("aid", undefined, options),
    },
    WitnessClient: contract("witness"),
    noteClient: () => ({
      coupon_bps: () => () => 440n,
      pay: pays(440_000_000n),
      payout: () => () => held.paid && { coupon: held.paid, holder_held: held.left },
    }),
    swapClient: () => ({
      open: () => () => 7n,
      revision_bps: () => () => 90n,
      settle: pays(90_000_000n),
      swap: () => () => ({ paid: held.paid, long_held: held.left, short_held: 0n }),
    }),
  };
});
vi.mock("../src/events", async () => ({ eventTx: (await functions()).eventTx }));

const keys = Keys.fromEnv({ requireMaster: true }, { FP_MASTER_SEED: "02".repeat(32) });
const net = writeNetwork({ WRITE_NETWORK: "testnet" });
const code = (name: string) => new TextEncoder().encode(name);
const GDP = SERIES.US_REAL_GDP_SAAR;

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "fp-stack-"));
  held.chain.reset();
  Object.assign(held, {
    deployed: [],
    cosigners: {},
    paid: undefined,
    left: 0n,
  });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** What every run starts from: the deployment file on disk, and nothing else. */
const common = () => {
  const path = join(dir, "demo.json");
  const file = DeploymentFile.exists(path)
    ? DeploymentFile.load(path)
    : DeploymentFile.create(path, {
        kind: "demo",
        network: "testnet",
        network_passphrase: net.passphrase,
        rpc_url: net.rpcUrl,
        key_source: "master-seed",
        accounts: {},
      });
  return { net, keys, file, log: () => {} };
};
const saved = () => common().file.data;
const stack = (build = "") =>
  deployStack({
    ...common(),
    wasm: { oracle: code(`oracle${build}`), market: code(`market${build}`) },
    params: DEMO_PARAMS,
    series: [GDP, SERIES.US_PAYEMS_CHG],
  });

describe("deploying the stack", () => {
  const STEPS = [
    "upload oracle wasm",
    "deploy oracle",
    "upload market wasm",
    "deploy market",
    "register US_REAL_GDP_SAAR",
    "register US_PAYEMS_CHG",
  ];

  it("binds the oracle to our keys and the market to that oracle, once", async () => {
    expect(await stack()).toEqual({ oracle: "C0", market: "C1" });
    expect(held.chain.sent).toEqual(STEPS);
    expect(held.deployed).toEqual([
      {
        kind: "oracle",
        code: sha256Hex(code("oracle")),
        args: {
          admin: keys.publicKey("admin"),
          attestors: keys.attestorPublicKeys(),
          threshold: 2,
          challenge_window: 30n,
          bond_token: "CNATIVE",
          bond_amount: 100_000_000n,
          as_of_grace: 172_800n,
        },
      },
      {
        kind: "market",
        code: sha256Hex(code("market")),
        args: { oracle: "C0", token: "CNATIVE" },
      },
    ]);
    expect(held.chain.series.get(GDP.id)).toEqual({
      unit: GDP.unit,
      scale: GDP.scale,
      labels: GDP.labels,
    });
    expect(saved()).toMatchObject({
      contracts: { oracle: { id: "C0", deploy_tx: "tx1" }, market: { id: "C1", deploy_tx: "tx3" } },
      attestors: { threshold: 2, public_keys_hex: keys.attestorPublicKeys().map(bytesToHex) },
      series: [
        { id: "US_REAL_GDP_SAAR", tx: "tx4" },
        { id: "US_PAYEMS_CHG", tx: "tx5" },
      ],
    });
    expect(saved().txs.map((t) => t.label)).toEqual(STEPS);

    await stack();
    expect(held.chain.sent).toEqual(STEPS);
  });

  it.each(STEPS.map((step, place) => ({ step, place })))(
    "goes on from '$step' after its answer got lost",
    async ({ step, place }) => {
      held.chain.losesAnswerTo = place;
      await expect(stack()).rejects.toThrow("socket hang up");
      held.chain.losesAnswerTo = undefined;
      const { oracle, market } = await stack();
      // Only a series can be found on chain. The code is sent again, which changes nothing, and a
      // contract is deployed again. The one that nobody heard of stays unused.
      const again = step.startsWith("register") ? [] : [step];
      expect([...held.chain.sent].sort()).toEqual([...STEPS, ...again].sort());
      expect(saved().contracts).toMatchObject({ oracle: { id: oracle }, market: { id: market } });
      expect(held.deployed[Number(market.slice(1))]!.args).toEqual({ oracle, token: "CNATIVE" });
      expect(saved().series?.map((s) => s.id)).toEqual([GDP.id, "US_PAYEMS_CHG"]);
    },
  );

  it("registers nothing while the oracle can't be asked what it has", async () => {
    vi.spyOn(held.chain.series, "get").mockImplementationOnce(() => {
      throw new Error("no answer");
    });
    await expect(stack()).rejects.toThrow("no answer");
    expect(held.chain.sent).toEqual(STEPS.slice(0, 4));
  });

  it("never mixes two builds", async () => {
    await stack();
    await expect(stack(" changed")).rejects.toThrow("refusing to mix");
    expect(held.chain.sent).toEqual(STEPS);
  });
});

it("shows one series of the oracle as a feed, once", async () => {
  const feed = () =>
    deployFeed({ ...common(), wasm: code("feed"), series: GDP.id, firstPeriod: 20261 });
  await expect(feed()).rejects.toThrow("has no contracts yet");
  const { oracle } = await stack();
  expect(await feed()).toMatchObject({ id: "C2", series: GDP.id, first_period: 20261 });
  expect(held.deployed[2]).toMatchObject({
    kind: "feed",
    args: { oracle, series: GDP.id, first_period: 20261 },
  });
  const { length } = held.chain.sent;
  expect((await feed()).id).toBe("C2");
  expect(held.chain.sent).toHaveLength(length);
});

const ready = (value: bigint, label: string): Resolution => ({
  tag: "Ready",
  values: [value, label, 1_793_277_000n],
});

describe("a note", () => {
  const spec: NoteSpec = {
    name: "first",
    period: 20263,
    policy: { tag: "FirstPrint", values: undefined },
    baseBps: 100n,
    capBps: 1_000n,
    principal: 10_000_000_000n,
    fallbackAt: 1_800_000_000n,
  };
  const issue = (name = spec.name) =>
    issueNote({ ...common(), wasm: code("note"), spec: { ...spec, name } });
  const pay = () => {
    const c = common();
    return payNote({ ...c, note: c.file.require("notes")[0]!, policy: spec.policy });
  };

  it("is issued on its terms and paid on the oracle's answer, once", async () => {
    const { oracle } = await stack();
    const note = await issue();
    expect(held.deployed.at(-1)).toMatchObject({
      kind: "note",
      args: {
        terms: {
          oracle,
          period: 20263,
          policy: spec.policy,
          principal: spec.principal,
          issuer: keys.publicKey("issuer"),
          holder: keys.publicKey("holder"),
        },
      },
    });
    expect(note).toMatchObject({ policy: "FirstPrint", base_bps: 100, principal: "10000000000" });
    expect(await issue()).toEqual(note);
    // Each note is a contract of its own.
    const { name, id } = await issue("second");
    expect([name, id]).toEqual(["second", `C${held.deployed.length - 1}`]);
    expect(id).not.toBe(note.id);

    held.chain.answers.set("FirstPrint", ready(34n, "ADV"));
    const paid = await pay();
    expect(paid).toMatchObject({
      answer: { label: "ADV", value: "34" },
      coupon_bps: 440,
      amount: "440000000",
    });
    expect(await pay()).toEqual(paid);
    expect(saved().notes).toMatchObject([{ ...note, pay: paid }, { name: "second" }]);
    expect(saved().notes![1]!.pay).toBeUndefined();
    expect(held.chain.sent.slice(-4)).toEqual([
      "upload note wasm",
      "issue note first",
      "issue note second",
      "pay note first",
    ]);
  });

  it("isn't paid while the oracle has no answer, nor called paid when the holder got nothing", async () => {
    await stack();
    await issue();
    await expect(pay()).rejects.toThrow("first: the oracle answers Pending");
    expect(held.chain.sent.at(-1)).toBe("issue note first");
    held.chain.answers.set("FirstPrint", ready(34n, "ADV"));
    held.left = 1n;
    await expect(pay()).rejects.toThrow("the holder didn't get the coupon");
    expect(saved().notes![0]!.pay).toBeUndefined();
  });
});

describe("a swap", () => {
  const spec: SwapSpec = {
    name: "revision",
    period: 20263,
    from: { tag: "FirstPrint", values: undefined },
    to: { tag: "Label", values: ["SECOND"] },
    long: "holder",
    short: "issuer",
    notional: 10_000_000_000n,
    capBps: 200n,
    fallbackAt: 1_800_000_000n,
  };
  const open = (name = spec.name) =>
    openSwap({ ...common(), wasm: code("swap"), spec: { ...spec, name } });
  const settle = () => {
    const c = common();
    const { from, to } = spec;
    return settleSwap({ ...c, swap: c.file.require("swaps")[0]!, from, to });
  };

  it("is signed by both sides and settled on both answers, once", async () => {
    await stack();
    const swap = await open();
    expect(swap).toMatchObject({ id: 7, from: "FirstPrint", to: "Label(SECOND)", cap_bps: 200 });
    expect(held.cosigners["open swap revision"]).toEqual([keys.publicKey("issuer")]);
    expect(await open()).toEqual(swap);
    // A second one goes into the same contract.
    expect((await open("another")).name).toBe("another");
    expect(saved().swaps!.map((s) => s.name)).toEqual(["revision", "another"]);
    expect(held.deployed.filter((c) => c.kind === "swap")).toHaveLength(1);

    held.chain.answers.set("FirstPrint", ready(34n, "ADV"));
    await expect(settle()).rejects.toThrow("revision: the oracle answers Pending");
    held.chain.answers.set("Label(SECOND)", ready(43n, "SECOND"));
    const settled = await settle();
    expect(settled).toMatchObject({
      from: { label: "ADV", value: "34" },
      to: { label: "SECOND", value: "43" },
      revision_bps: 90,
      amount: "90000000",
    });
    expect(await settle()).toEqual(settled);
    expect(held.chain.sent.filter((l) => l === "settle swap revision")).toHaveLength(1);
  });

  it("isn't called settled while its contract still holds something", async () => {
    await stack();
    await open();
    held.chain.answers.set("FirstPrint", ready(34n, "ADV"));
    held.chain.answers.set("Label(SECOND)", ready(43n, "SECOND"));
    held.left = 1n;
    await expect(settle()).rejects.toThrow("swap revision: not paid out");
    expect(saved().swaps![0]!.settle).toBeUndefined();
  });
});

/** Runs a step until it comes to its end, and loses the answer to each of its transactions. */
const unlucky = async <T>(step: () => Promise<T>): Promise<T> => {
  for (;;) {
    held.chain.losesAnswerTo = held.chain.sent.length;
    const done = await step().catch((e: Error) => void expect(e.message).toBe("socket hang up"));
    if (done) return done;
  }
};

describe("cover", () => {
  const label = (name: string) => ({ tag: "Label" as const, values: [name] as const });
  const spec: CoverSpec = {
    name: "jobs",
    question: "Did the US add more than 100,000 jobs in June 2025?",
    series: "US_PAYEMS_CHG",
    period: 202506,
    cmp: "Gt",
    threshold: 100n,
    scale: 0,
    paidOn: { tag: "FirstPrint", values: undefined },
    later: [label("REV1"), label("REV2")],
    writer: "issuer",
    limit: 1_000n,
    priceBps: 2_000n,
    salesCloseAt: 1_800_000_000n,
    fallbackAt: 1_800_000_100n,
  };
  const sell = async () => {
    const c = common();
    await deployCover({ ...c, wasm: code("cover") });
    const cover = await openCover({ ...c, spec });
    await buyCover({ ...c, cover, role: "holder", amount: 1_000n });
    return cover;
  };
  const settle = () => {
    const c = common();
    return settleCover({ ...c, cover: c.file.require("covers")[0]! });
  };
  const ofCover = () => held.chain.sent.filter((l) => l.includes("cover") || l.startsWith("pay"));
  const SOLD = ["upload cover wasm", "deploy cover", "open cover jobs", "buy cover jobs"];

  it("is offered, bought, settled and paid out once", async () => {
    await expect(sell()).rejects.toThrow("has no contracts yet");
    await stack();
    const cover = await sell();
    expect(cover).toMatchObject({
      id: 0,
      paid_on: "FirstPrint",
      later: ["Label(REV1)", "Label(REV2)"],
      bought: [{ role: "holder", amount: "1000", premium: "200" }],
      paid: [],
    });
    expect(await sell()).toEqual(cover);
    expect(ofCover()).toEqual(SOLD);

    const settled = await settle();
    expect(settled.settle).toMatchObject({ outcome: "Changed", sold: "1000", premiums: "200" });
    expect(settled.paid).toMatchObject([
      { role: "holder", amount: "1000" },
      { role: "issuer", amount: "200" },
    ]);
    expect(await settle()).toEqual(settled);
    expect(saved().covers).toEqual([settled]);
    expect(ofCover()).toEqual([...SOLD, "settle cover jobs", "pay buyer jobs", "pay writer jobs"]);
  });

  it("asks for nothing for the buyers when the answer stood", async () => {
    await stack();
    await sell();
    held.chain.coverOutcome = "Stood";
    expect((await settle()).paid).toMatchObject([{ role: "issuer", amount: "1200" }]);
    expect(ofCover().slice(SOLD.length)).toEqual(["settle cover jobs", "pay writer jobs"]);
  });

  it("never offers, buys, settles or pays again after an answer got lost", async () => {
    await stack();
    await deployCover({ ...common(), wasm: code("cover") });
    expect(await unlucky(sell)).toMatchObject({
      id: 0,
      open_tx: `tx${held.chain.sent.indexOf("open cover jobs")}`,
      bought: [{ role: "holder", amount: "1000", premium: "200" }],
    });
    expect(ofCover()).toEqual(SOLD);
    const settled = await unlucky(settle);
    expect(settled.settle).toEqual({
      outcome: "Changed",
      sold: "1000",
      premiums: "200",
      tx: `tx${held.chain.sent.indexOf("settle cover jobs")}`,
    });
    expect(settled.paid.map((p) => [p.role, p.amount])).toEqual([
      ["holder", "1000"],
      ["issuer", "200"],
    ]);
    expect(ofCover()).toEqual([...SOLD, "settle cover jobs", "pay buyer jobs", "pay writer jobs"]);
  });

  it("takes over what somebody else settled and paid, and says what came of it", async () => {
    await stack();
    await sell();
    held.chain.coverOutcome = "Refund";
    held.chain.forgetful = true;
    const calls = held.chain.functions(ContractCallError).coverClient();
    const buyer = keys.publicKey("holder");
    calls.settle({ id: 0n })();
    calls.pay_buyer({ id: 0n, buyer })();
    calls.pay_writer({ id: 0n })();
    const settled = await settle();
    expect(settled.settle).toEqual({
      outcome: "Refund",
      sold: "1000",
      premiums: "200",
      tx: undefined,
    });
    expect(settled.paid.map((p) => [p.role, p.amount, p.tx])).toEqual([
      ["holder", "200", undefined],
      ["issuer", "1000", undefined],
    ]);
    expect(ofCover()).toEqual(SOLD);
  });

  it("settles what is ready, and goes on past an offer that waits or fails", async () => {
    await stack();
    const ready = await sell();
    const client = held.chain.functions(ContractCallError).coverClient();
    for (const outcome of ["Open", "Broken"]) {
      client.open({ terms: { writer: keys.publicKey("issuer") } as Terms })();
      held.chain.refusesToSettle.set(
        BigInt(held.chain.offers.length - 1),
        outcome === "Open" ? "NotFinalYet" : "OfferUnknown",
      );
    }
    const other = (id: number, name: string) => ({ ...ready, id, name, bought: [], paid: [] });
    const lines: string[] = [];
    const ctx = { ...common(), log: (m: string) => void lines.push(m) };
    await expect(settleCovers(ctx, [other(1, "early"), other(2, "broken"), ready])).rejects.toThrow(
      /^cover broken: .*OfferUnknown/,
    );
    expect(lines[0]).toBe("cover early: not ready to settle yet (NotFinalYet)");
    expect(ready.settle?.outcome).toBe("Changed");
  });

  it("doesn't take another account's offer for its own", async () => {
    await stack();
    const c = common();
    await deployCover({ ...c, wasm: code("cover") });
    held.chain
      .functions(ContractCallError)
      .coverClient()
      .open({ terms: {} as Terms })();
    expect((await openCover({ ...c, spec })).id).toBe(1);
  });
});

describe("a witness", () => {
  const spec = { workflow: "somebody/reads/.github/workflows/w.yml@c0de", owner: 7n, keys: [] };
  const deploy = (workflow = spec.workflow) => {
    const { net, file, log } = common();
    const kp = keys.keypair("admin");
    return deployWitness({
      ...{ net, kp, file, log, wasm: code("witness") },
      spec: { ...spec, workflow },
    });
  };

  it("belongs to the file's oracle, and is deployed once for each workflow", async () => {
    await stack();
    expect([await deploy(), await deploy()]).toEqual(["C2", "C2"]);
    expect(held.deployed[2]).toEqual({
      kind: "witness",
      code: sha256Hex(code("witness")),
      args: { oracle: "C0", ...spec },
    });
    expect(saved().contracts!.witness).toEqual({
      id: "C2",
      deploy_tx: `tx${held.chain.sent.indexOf("deploy witness")}`,
      workflow: spec.workflow,
      owner: "7",
    });
    // The reading program has changed, so its commit has another name.
    expect(await deploy("somebody/reads/.github/workflows/w.yml@beef")).toBe("C3");
    const sent = held.chain.sent.filter((l) => l.includes("witness"));
    expect(sent).toEqual(["upload witness wasm", "deploy witness", "deploy witness"]);
  });
});

describe("aid", () => {
  const FIRST = { tag: "FirstPrint", values: undefined } as const;
  const REPORT = { tag: "Label", values: ["REPORT"] } as const;
  const spec: AidSpec = {
    name: "patricia",
    series: SERIES.NHC_LANDFALL_MB.id,
    period: 2015220,
    cmp: "Lte",
    scale: 0,
    parts: [
      { on: [FIRST], threshold: 932n, amount: 100n },
      { on: [FIRST, REPORT], threshold: 910n, amount: 50n },
    ],
    fund: "issuer",
    people: ["holder", "bettor-yes"],
    fallbackAt: 1_800_000_000n,
  };
  const open = async (name = spec.name) => {
    const c = common();
    await deployAid({ ...c, wasm: code("aid") });
    return openAid({ ...c, spec: { ...spec, name } });
  };
  const pay = () => {
    const c = common();
    return payAid({ ...c, aid: c.file.require("aids")[0]! });
  };
  const ofAid = () => held.chain.sent.filter((l) => l.includes("aid"));
  const OPENED = ["upload aid wasm", "deploy aid", "open aid patricia"];
  const decided = () => saved().aids![0]!.parts.map((p) => p.decided?.outcome);

  it("is opened once, and each part is paid once its figures decide it", async () => {
    await expect(open()).rejects.toThrow("has no contracts yet");
    await stack();
    const aid = await open();
    expect(held.chain.aids[0]!.terms).toMatchObject({
      oracle: "C0",
      people: [keys.publicKey("holder"), keys.publicKey("bettor-yes")],
      fund: keys.publicKey("issuer"),
      token: "CNATIVE",
      parts: spec.parts,
    });
    expect(aid).toMatchObject({
      id: 0,
      parts: [
        { on: ["FirstPrint"], threshold: "932", amount: "100" },
        { on: ["FirstPrint", "Label(REPORT)"], threshold: "910", amount: "50" },
      ],
      fund: "issuer",
      people: ["holder", "bettor-yes"],
    });
    expect(await open()).toEqual(aid);
    expect(ofAid()).toEqual(OPENED);

    await expect(pay()).rejects.toThrow("NotFinalYet");
    held.chain.decides = ["Paid"];
    await pay();
    expect(decided()).toEqual(["Paid", undefined]);
    await expect(pay()).rejects.toThrow("NotFinalYet");
    held.chain.decides = ["Paid", "Returned"];
    const done = await pay();
    expect(done.parts.map((p) => p.decided?.outcome)).toEqual(["Paid", "Returned"]);
    expect(done.parts[0]!.decided!.tx).not.toBe(done.parts[1]!.decided!.tx);
    // Nothing is left to pay, so nothing more is sent.
    expect(await pay()).toEqual(done);
    expect(saved().aids).toEqual([done]);
    expect(ofAid()).toEqual([...OPENED, "pay aid patricia", "pay aid patricia"]);
  });

  it("never opens or pays again after an answer got lost", async () => {
    await stack();
    await deployAid({ ...common(), wasm: code("aid") });
    const sentAs = (label: string) => `tx${held.chain.sent.indexOf(label)}`;
    expect(await unlucky(open)).toMatchObject({ id: 0, open_tx: sentAs("open aid patricia") });
    held.chain.decides = ["Paid", "Paid"];
    const tx = "pay aid patricia";
    expect((await unlucky(pay)).parts.map((p) => p.decided)).toEqual([
      { outcome: "Paid", tx: sentAs(tx) },
      { outcome: "Paid", tx: sentAs(tx) },
    ]);
    expect(ofAid()).toEqual([...OPENED, tx]);
    // One transaction paid both parts, so it's on the list once.
    expect(saved().txs.filter((t) => t.label === tx)).toHaveLength(1);
  });

  it("takes over what somebody else paid, also when the network has forgotten it", async () => {
    await stack();
    await open();
    held.chain.decides = ["Paid", "Returned"];
    held.chain.forgetful = true;
    held.chain.functions(ContractCallError).aidClient().pay({ id: 0n })();
    expect((await pay()).parts.map((p) => p.decided)).toEqual([
      { outcome: "Paid", tx: undefined },
      { outcome: "Returned", tx: undefined },
    ]);
    expect(ofAid()).toEqual(OPENED);
  });

  it("asks a witness for the figures if it names one", async () => {
    await stack();
    const c = common();
    await deployAid({ ...c, wasm: code("aid") });
    const direct = await openAid({ ...c, spec });
    const checked = await openAid({ ...c, spec: { ...spec, name: "checked", source: "CWITNESS" } });
    expect(held.chain.aids.map((a) => a.terms.oracle)).toEqual(["C0", "CWITNESS"]);
    expect([direct.source, checked.source]).toEqual([undefined, "CWITNESS"]);
  });

  it("doesn't take another fund's aid for its own", async () => {
    await stack();
    const c = common();
    await deployAid({ ...c, wasm: code("aid") });
    const others = { people: [], parts: [] } as unknown as AidTerms;
    held.chain.functions(ContractCallError).aidClient().open({ terms: others })();
    expect((await openAid({ ...c, spec })).id).toBe(1);
  });
});
