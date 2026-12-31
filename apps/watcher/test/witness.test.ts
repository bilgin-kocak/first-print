/** Standing witness for an oracle in memory, on a machine of GitHub's in memory. */
import type { Run } from "@first-print/bindings/witness";
import { writeNetwork, type TxRecord } from "@first-print/chain";
import type { FakeChain } from "@first-print/chain/testing";
import {
  SERIES,
  bytesToHex,
  claimMessage,
  claimsAudience,
  encodeClaim,
  keysAudience,
  networkId,
  readJobToken,
  sha256,
  utf8,
  type VintageInput,
} from "@first-print/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  RefusedError,
  attestedOnlyVintage,
  standWitness,
  toContractInput,
  type Pointer,
} from "../src/index";

const ORACLE = "C".padEnd(56, "A");
const WORKFLOW = `someone/repo/.github/workflows/witness.yml@${"a".repeat(40)}`;
const [US, OTHERS] = [7n, 8n];
/** Stand-ins for 2048-bit moduli. Nothing here calculates with them. */
const modulus = (i: number) => new Uint8Array(256).fill(i);

/** What the contract has, and what it does with a token but for checking the signature. */
interface FakeWitness {
  config: {
    oracle: string;
    workflow: string;
    owner: bigint;
    keys: Uint8Array[];
    keys_from: bigint;
  };
  runs: Map<string, Run[]>;
}
const held = vi.hoisted(
  () => ({ funded: 0 }) as { chain: FakeChain; witness: FakeWitness; funded: number },
);
vi.mock("@first-print/chain", async (original) => {
  const actual = await original<typeof import("@first-print/chain")>();
  const { FakeChain } = await import("@first-print/chain/testing");
  held.chain = new FakeChain();
  type Shown = { token: Uint8Array; key: number };
  /** The run that a token is of, if its key and its audience are right. */
  const shown = ({ token, key }: Shown, audience: string): Run => {
    const { config } = held.witness;
    const { kid, fields } = readJobToken(new TextDecoder().decode(token));
    if (kid !== `key ${config.keys[key]?.[0]}`)
      throw new actual.ContractCallError("confirm", "BadSignature");
    if (fields.aud !== audience) throw new actual.ContractCallError("confirm", "OtherResult");
    const owner = BigInt(fields.repository_owner_id as string);
    return { owner, id: BigInt(fields.run_id as string), repository: "a/b", at: 0n };
  };
  return {
    ...actual,
    ...held.chain.functions(actual.ContractCallError),
    fund: async () => void held.funded++,
    witnessClient: () => ({
      config: () => () => ({ ...held.witness.config }),
      runs: (v: Pointer) => () => {
        const { vintages } = held.chain.periods.get(`${v.series} ${v.period}`)!;
        const live = vintages.findLast((x) => x.input.label === v.label)!;
        return held.witness.runs.get(bytesToHex(live.input.doc_sha256)) ?? [];
      },
      confirm: (o: Shown & { claims: Uint8Array[] }) => () => {
        const run = shown(o, claimsAudience(o.claims));
        for (const claim of o.claims) {
          const doc = documentOf.get(bytesToHex(claim))!;
          held.witness.runs.set(doc, [...(held.witness.runs.get(doc) ?? []), run]);
        }
        return run;
      },
      renew: (o: Shown & { keys: Uint8Array[] }) => () => {
        const run = shown(o, keysAudience(o.keys));
        Object.assign(held.witness.config, { keys: o.keys, keys_from: run.id });
        return run;
      },
    }),
  };
});

const net = writeNetwork({ WRITE_NETWORK: "testnet" });
const context = { networkId: networkId(net.passphrase), oracle: ORACLE };
/** The document behind each claim, because the contract only gets to see claims. */
const documentOf = new Map<string, string>();

const pointer = (label: string, period = 202506): Pointer => ({
  series: "US_PAYEMS_CHG",
  period,
  label,
  source_url: `https://example.org/${period}/${label}`,
});
/** What the document of a figure says. */
const says = (v: Pointer, value = 147n): VintageInput =>
  attestedOnlyVintage({
    ...v,
    value,
    releasedAt: 1_751_545_800,
    docSha256: bytesToHex(sha256(utf8(v.source_url!))),
    extractor: "reader/2",
  });
/** Puts a figure on the oracle, as `v` or changed. */
function record(p: Pointer, v: VintageInput = says(p), status: "Final" | "Voided" = "Final") {
  const { series, period } = p;
  const key = `${series} ${period}`;
  if (!held.chain.periods.has(key)) held.chain.periods.set(key, { skipped: [], vintages: [] });
  const { vintages } = held.chain.periods.get(key)!;
  const attempt = vintages.filter((x) => x.input.label === p.label).length;
  vintages.push({
    attempt,
    challenger: null,
    finalizes_at: 0n,
    input: toContractInput(v),
    proposed_at: 0n,
    status: { tag: status, values: undefined },
  });
  const claim = claimMessage(encodeClaim({ ...context, series, period, attempt }, v));
  documentOf.set(bytesToHex(claim), bytesToHex(v.docSha256));
}

const part = (x: unknown) => Buffer.from(JSON.stringify(x)).toString("base64url");
let lines: string[];
/** GitHub, for a run of `workflow` that signs with key `signs` and publishes `keys`. */
const github = ({ workflow = WORKFLOW, signs = 1, keys = [1, 2], account = US } = {}) => {
  const asked: string[] = [];
  return {
    asked,
    account,
    token: async (aud: string) => {
      asked.push(aud);
      const fields = {
        aud,
        job_workflow_ref: workflow,
        repository_owner_id: `${account}`,
        run_id: "99",
      };
      return `${part({ kid: `key ${signs}` })}.${part(fields)}.c2ln`;
    },
    keys: async () => new Map(keys.map((i) => [`key ${i}`, modulus(i)])),
  };
};
const run = (
  figures: Pointer[],
  job = github(),
  derive: (v: Pointer) => Promise<VintageInput> = async (v) => says(v),
) =>
  standWitness({
    net,
    contract: "CWITNESS",
    figures,
    job,
    derive,
    log: (l) => lines.push(l),
  });
const outcomes = ({ findings }: Awaited<ReturnType<typeof run>>) =>
  Object.fromEntries(findings.map((f) => [f.figure.label, f.why ? [f.outcome, f.why] : f.outcome]));
const labels = (txs: TxRecord[]) => txs.map((t) => t.label);

beforeEach(() => {
  lines = [];
  documentOf.clear();
  held.chain.reset();
  const { id, unit, scale, labels } = SERIES.US_PAYEMS_CHG;
  held.chain.series.set(id, { unit, scale, labels: [...labels] });
  held.funded = 0;
  held.witness = {
    config: {
      oracle: ORACLE,
      workflow: WORKFLOW,
      owner: US,
      keys: [modulus(1), modulus(2)],
      keys_from: 0n,
    },
    runs: new Map(),
  };
});

describe("standing witness", () => {
  it("confirms the figures that it reads the same, and says what is wrong with the others", async () => {
    const figures = ["SAME", "VALUE", "TIME", "OLDER", "GONE", "THROWN_OUT", "AGAIN"].map((l) =>
      pointer(l),
    );
    const [same, value, time, older, gone, thrownOut, again] = figures as [
      Pointer,
      Pointer,
      Pointer,
      Pointer,
      Pointer,
      Pointer,
      Pointer,
    ];
    record(same);
    record(value, says(value, 200n));
    record(time, { ...says(time), releasedAt: 1n, value: 1n });
    record(older, { ...says(older), extractor: sha256(utf8("reader/1")) });
    record(gone);
    record(thrownOut, says(thrownOut), "Voided");
    // Thrown out once, and then put on record as the document has it.
    record(again, says(again, 1n), "Voided");
    record(again);
    const out = await run(figures, github(), async (v) => {
      if (v === gone) throw new RefusedError("the archive has nothing there");
      return says(v);
    });
    expect(outcomes(out)).toEqual({
      SAME: "confirmed",
      VALUE: ["differs", "not the same: value"],
      TIME: ["differs", "not the same: value, release time"],
      OLDER: ["older reader", "not the same: reader"],
      GONE: ["unread", "refused: the archive has nothing there"],
      AGAIN: "confirmed",
    });
    expect(labels(out.txs)).toEqual(["confirm 2 figures"]);
    expect([...held.witness.runs.values()].flat()).toMatchObject([
      { owner: US, id: 99n },
      { owner: US, id: 99n },
    ]);
    expect(held.funded).toBe(1);
    expect(lines).toContain("US_PAYEMS_CHG 202506 VALUE = 200: differs, not the same: value");
  });

  it("does nothing twice, but adds its word to somebody else's", async () => {
    const [ours, theirs] = [pointer("FIRST"), pointer("REV1")];
    record(ours);
    record(theirs);
    const by = (owner: bigint): Run => ({ owner, id: 1n, repository: "a/b", at: 0n });
    held.witness.runs.set(bytesToHex(says(ours).docSha256), [by(OTHERS), by(US)]);
    held.witness.runs.set(bytesToHex(says(theirs).docSha256), [by(OTHERS)]);
    const read: string[] = [];
    const derive = async (v: Pointer) => {
      read.push(v.label);
      return says(v);
    };
    expect(outcomes(await run([ours, theirs], github(), derive))).toEqual({
      FIRST: "known",
      REV1: "confirmed",
    });
    expect(read).toEqual(["REV1"]);

    const job = github();
    const { findings, txs } = await run([ours, theirs], job, derive);
    expect(findings.map((f) => f.outcome)).toEqual(["known", "known"]);
    // Neither a token nor an account for nothing.
    expect([txs, job.asked, held.funded]).toEqual([[], [], 1]);
  });

  it("sends no more claims at once than one event can hold", async () => {
    const figures = Array.from({ length: 101 }, (_, i) => pointer("FIRST", 300001 + i));
    figures.forEach((v) => record(v));
    const { txs } = await run(figures);
    expect(labels(txs)).toEqual(["confirm 100 figures", "confirm 1 figures"]);
    expect(held.witness.runs.size).toBe(101);
  });

  it("sends fewer where the contract keeps a list of accounts", async () => {
    const figures = Array.from({ length: 26 }, (_, i) => pointer("FIRST", 300001 + i));
    figures.forEach((v) => record(v));
    const { txs } = await run(figures, github({ account: OTHERS }));
    expect(labels(txs)).toEqual(["confirm 25 figures", "confirm 1 figures"]);
  });

  it.each([
    ["unit", { unit: "jobs" }],
    ["decimals", { scale: 1 }],
    ["first version", { labels: ["REV1", "FIRST", "REV2", "BENCH"] }],
  ])("doesn't confirm a figure in a series with another %s than here", async (_what, change) => {
    const series = held.chain.series;
    series.set("US_PAYEMS_CHG", { ...series.get("US_PAYEMS_CHG")!, ...change });
    record(pointer("FIRST"));
    const out = await run([pointer("FIRST")]);
    expect(outcomes(out)).toEqual({
      FIRST: ["differs", "not the same: unit, decimals or order of the versions"],
    });
    expect(out.txs).toEqual([]);
  });

  it("doesn't send a token that the contract would refuse", async () => {
    record(pointer("FIRST"));
    const workflow = WORKFLOW.replace("a".repeat(40), "b".repeat(40));
    await expect(run([pointer("FIRST")], github({ workflow }))).rejects.toThrow(
      `the contract wants a run of ${WORKFLOW}, and this is ${workflow}`,
    );
    await expect(run([pointer("FIRST")], github({ signs: 3 }))).rejects.toThrow(
      "the contract doesn't know the key that GitHub signs with: key 3",
    );
    expect(held.chain.sent).toEqual([]);
  });
});

describe("GitHub's list of keys", () => {
  it("is renewed as soon as it has changed, before anything else", async () => {
    record(pointer("FIRST"));
    const { txs } = await run([pointer("FIRST")], github({ signs: 2, keys: [3, 2] }));
    expect(labels(txs)).toEqual(["renew GitHub's keys", "confirm 1 figures"]);
    expect(held.witness.config).toMatchObject({ keys: [modulus(3), modulus(2)], keys_from: 99n });
  });

  it("is renewed even when there is nothing to confirm", async () => {
    expect(labels((await run([], github({ keys: [1, 2, 3] }))).txs)).toEqual([
      "renew GitHub's keys",
    ]);
  });

  it("is left alone by an account that the contract wouldn't take it from", async () => {
    record(pointer("FIRST"));
    const job = github({ keys: [1, 2, 3], account: OTHERS });
    expect(labels((await run([pointer("FIRST")], job)).txs)).toEqual(["confirm 1 figures"]);
    expect(held.witness.config.keys_from).toBe(0n);
  });

  it("may be in another order", async () => {
    expect((await run([], github({ keys: [2, 1] }))).txs).toEqual([]);
  });
});
