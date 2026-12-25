/**
 * What fixtures/feeds/ampleforth-bea-revision.json holds: how BEA's new base
 * year of September 2023 reached a live contract. Once a day, Ampleforth's
 * policy contract on Ethereum divided BEA's PCE price index by the index of
 * July 2019, a constant in its code, to get the dollar target of its token.
 * Then it grew or shrank every balance. Its runs, the token's supply and the
 * proposal that corrected it are event logs, so all of it is read from the
 * chain. Logs that don't add up are refused.
 */
import { isoSeconds } from "@first-print/core";
import { words } from "./feed-history";

export interface Log {
  topics: string[];
  data: string;
  blockNumber: string;
  transactionHash: string;
}

/** The first topic of each event: the keccak-256 hash of its signature. */
export const EVENTS = {
  /**
   * Policy, until the correction: LogRebase(uint256 indexed epoch, uint256 exchangeRate, uint256
   * cpi, int256 requestedSupplyAdjustment, uint256 timestampSec)
   */
  run: "0x41d948a7f29cc695f5d4b3ec147f766bffa165ddd317470fbe05c86d0a9c3e04",
  /**
   * Policy, since then: LogRebaseV2(uint256 indexed epoch, uint256 exchangeRate, uint256
   * targetRate, int256 requestedSupplyAdjustment)
   */
  corrected: "0x7399879426afecf71162ff2c4158fd1a28abe8d243658c82f54b0335a843710f",
  /** Token: LogRebase(uint256 indexed epoch, uint256 totalSupply) */
  supply: "0x72725a3b1e5bd622d6bcd1339bb31279c351abe8f541ac7fd320f24e1b1641f2",
  /**
   * Governor: ProposalCreated(uint256 id, address proposer, address[] targets, uint256[] values,
   * string[] signatures, bytes[] calldatas, uint256 startBlock, uint256 endBlock, string
   * description)
   */
  created: "0x7d84a6263ae0d98d3329bd7b46bb4e8d6f98cd35a7adb45c274c8b7fd5ebd5e0",
  /** Governor: ProposalExecuted(uint256 id) */
  executed: "0x712ae1383f79ac853f8d882153778e0260ef8f03b504e2866e0593e04d2b291f",
} as const;

/** What the proposal says, word for word. */
const QUOTES = {
  wrong: "the protocol is calculating a price target of (120.550 / 109.195) = $1.10",
  right: "rather than the more correct (120.550 / 103.422) = $1.16",
  next: "Continue exploring alternative data sources which do not revise past data.",
} as const;
/** How close to the corrected target a price has to be, in percent, to count as close. */
const CLOSE = 2n;

/** BEA's release, and its own words on what it changed. */
export interface BeaRelease {
  url: string;
  sha256: string;
  date: string;
  quote: string;
}

export interface PolicyRun {
  epoch: number;
  at: string;
  tx: string;
  /** Dollars per AMPL on the market. */
  price: string;
  /** BEA's price index as the contract received it. The corrected code no longer logs it. */
  index?: string;
  /** Dollars per AMPL the contract aimed at. */
  target: string;
  /**
   * AMPL added to all balances together, or taken from them, and how many there were afterwards.
   */
  supply_change: string;
  supply: string;
}

export interface RevisionCase {
  retrieved_at: string;
  source: string;
  policy: string;
  token: string;
  governor: string;
  bea: BeaRelease;
  proposal: {
    id: number;
    title: string;
    created_at: string;
    created_tx: string;
    executed_at: string;
    executed_tx: string;
    quotes: Record<keyof typeof QUOTES, string>;
  };
  /** The index of July 2019, before and after BEA's change. */
  base: { before: string; after: string };
  /** The runs that divided the changed index by the old base. */
  wrong: {
    runs: number;
    from: string;
    to: string;
    target: string;
    corrected: string;
    index_before: string;
    index: string;
  };
  /**
   * Those of them that added supply although the price was within `percent` of the corrected
   * target.
   */
  needless: { runs: number; percent: number; ampl: string };
  runs: PolicyRun[];
}

const ONE = 10n ** 18n;
const signed = (w: bigint) => BigInt.asIntN(256, w);
const abs = (n: bigint) => (n < 0n ? -n : n);
const epochOf = (l: Log) => Number(BigInt(l.topics[1] ?? "-1"));

/** An unsigned 18-decimal number, rounded. */
function fixed(n: bigint, decimals: number): string {
  const unit = 10n ** BigInt(18 - decimals);
  const s = ((n + unit / 2n) / unit).toString().padStart(decimals + 1, "0");
  return `${s.slice(0, -decimals)}.${s.slice(-decimals)}`;
}
const parse = (figure: string) =>
  BigInt(figure.replace(".", "").padEnd(figure.indexOf(".") + 18, "0"));
/** The token has nine decimals. */
const ampl = (n: bigint) => (n / 10n ** 9n).toString();

/**
 * The last argument of ProposalCreated. Its ninth word says where the text's length and bytes are.
 */
function proposalText(l: Log): string {
  const w = words(l.data);
  const at = Number(w[8]) / 32;
  return Buffer.from(l.data.slice(2 + (at + 1) * 64), "hex")
    .subarray(0, Number(w[at]))
    .toString("utf8");
}

/** `timeOf` gives a block's time: the corrected code and the governor don't log one. */
export function toRevisionCase(
  on: { source: string; policy: string; token: string; governor: string; bea: BeaRelease },
  logs: { created: Log; executed: Log; runs: readonly Log[] },
  timeOf: (block: string) => string,
  retrievedAt: string,
): RevisionCase {
  if (logs.created.topics[0] !== EVENTS.created || logs.executed.topics[0] !== EVENTS.executed)
    throw new Error("these aren't a proposal's logs");
  const id = Number(words(logs.created.data)[0]);
  if (Number(words(logs.executed.data)[0]) !== id)
    throw new Error(`the executed proposal isn't number ${id}`);
  const text = proposalText(logs.created);
  for (const quote of Object.values(QUOTES))
    if (!text.includes(quote)) throw new Error(`proposal ${id} doesn't say “${quote}”`);
  const figure = (re: RegExp) => {
    const m = re.exec(text)?.[1];
    if (!m) throw new Error(`proposal ${id} doesn't give the index of July 2019`);
    return m;
  };
  const base = {
    before: figure(/PCE in July 2019 when AMPL launched was (\d+\.\d{3})/),
    after: figure(/recorded PCE for July 2019 today is now (\d+\.\d{3})/),
  };

  const of = (topic: string) =>
    logs.runs.filter((l) => l.topics[0] === topic).sort((a, b) => epochOf(a) - epochOf(b));
  const supplies = new Map(of(EVENTS.supply).map((l) => [epochOf(l), words(l.data)[0]!]));
  const runs = [...of(EVENTS.run), ...of(EVENTS.corrected)].map((l, i, all) => {
    const epoch = epochOf(l);
    if (epoch !== epochOf(all[0]!) + i)
      throw new Error(`run ${epoch} doesn't follow the run before it`);
    const [price, second, change, at] = words(l.data) as [
      bigint,
      bigint,
      bigint,
      bigint | undefined,
    ];
    const old = l.topics[0] === EVENTS.run;
    const [supply, before] = [supplies.get(epoch), supplies.get(epoch - 1)];
    if (supply === undefined || (i > 0 && supply - before! !== signed(change)))
      throw new Error(`run ${epoch} didn't change the supply as it asked`);
    return {
      epoch,
      at: old ? isoSeconds(Number(at) * 1000) : timeOf(l.blockNumber),
      tx: l.transactionHash,
      price,
      index: old ? second : undefined,
      target: old ? (second * ONE) / parse(base.before) : second,
      change: signed(change),
      supply,
    };
  });

  const changed = runs.filter((r) => r.index !== undefined).at(-1)?.index;
  const wrong = runs.filter((r) => r.index !== undefined && r.index === changed);
  const before = runs[runs.indexOf(wrong[0]!) - 1];
  const after = runs.find((r) => r.index === undefined);
  if (changed === undefined || !before?.index || !after)
    throw new Error("the runs don't cover the days before and after BEA's change");
  const corrected = (changed * ONE) / parse(base.after);
  if (fixed(after.target, 4) !== fixed(corrected, 4))
    throw new Error(
      `the corrected contract aims at ${fixed(after.target, 4)}, not at ${fixed(corrected, 4)}`,
    );
  const needless = wrong.filter(
    (r) => r.change > 0n && abs(r.price - corrected) * 100n < corrected * CLOSE,
  );

  return {
    retrieved_at: retrievedAt,
    ...on,
    proposal: {
      id,
      title: text.split("\n")[0]!.replace(/^#\s*/, ""),
      created_at: timeOf(logs.created.blockNumber),
      created_tx: logs.created.transactionHash,
      executed_at: timeOf(logs.executed.blockNumber),
      executed_tx: logs.executed.transactionHash,
      quotes: { ...QUOTES },
    },
    base,
    wrong: {
      runs: wrong.length,
      from: wrong[0]!.at,
      to: wrong.at(-1)!.at,
      target: fixed(wrong[0]!.target, 4),
      corrected: fixed(corrected, 4),
      index_before: fixed(before.index, 3),
      index: fixed(changed, 3),
    },
    needless: {
      runs: needless.length,
      percent: Number(CLOSE),
      ampl: ampl(needless.reduce((sum, r) => sum + r.change, 0n)),
    },
    runs: runs.map((r) => ({
      epoch: r.epoch,
      at: r.at,
      tx: r.tx,
      price: fixed(r.price, 4),
      ...(r.index === undefined ? {} : { index: fixed(r.index, 3) }),
      target: fixed(r.target, 4),
      supply_change: ampl(r.change),
      supply: ampl(r.supply),
    })),
  };
}
