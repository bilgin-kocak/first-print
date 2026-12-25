/** What contracts on Ethereum have been told about US growth and prices, read from its nodes. */
import { isoSeconds } from "@first-print/core";
import { EVENTS, type Log, toRevisionCase } from "../ampleforth";
import { type FeedHistory, abiString, decodeRound, matchRounds, words } from "../feed-history";
import { document, json, writeFixture as write } from "../sources";
import { releases } from "./releases";

const ETHEREUM = "https://ethereum-rpc.publicnode.com";
/** Chainlink's feed of US GDP growth. */
const FEED = "0x1e9cb00c0AC8d2a171f44E63bE7532AD7224F6D1";
/**
 * Ampleforth on Ethereum mainnet: its contracts, proposal 23, and the blocks of its daily runs from
 * September 28 to October 17, 2023.
 */
const AMPLEFORTH = {
  /** Serves logs that old, which the node above doesn't. */
  source: "https://cloudflare-eth.com",
  batch: 10,
  policy: "0x1B228a749077b8e307C5856cE62Ef35d96Dca2ea",
  token: "0xD46bA6D942050d489DBd938a2C909A5d5039A161",
  governor: "0x8a994C6F55Be1fD2B4d0dc3B8f8F7D4E3a2dA8F1",
  created: 18293416,
  executed: 18340541,
  runs: [
    18231130, 18238261, 18245402, 18252561, 18259722, 18266889, 18274035, 18281189, 18288370,
    18295489, 18302647, 18309792, 18316936, 18324088, 18331219, 18338362, 18345504, 18352656,
    18359834, 18366977,
  ],
};
/** The release in which BEA moved its price indexes to another base year. */
const NEW_BASE_YEAR = {
  url: "https://www.bea.gov/sites/default/files/2023-09/gdp2q23_3rd.pdf",
  date: "2023-09-28",
  quote:
    "The reference year for chain-type quantity and price indexes and for the chain-dollar estimates is updated to 2017 from 2012.",
};

type Request = { method: string; params: unknown[] };
/**
 * JSON-RPC calls, in batches as small as the node wants them. A call without a result stops the
 * script.
 */
function rpc<T>(url: string, requests: readonly Request[], size = requests.length): T[] {
  if (requests.length > size)
    return [
      ...rpc<T>(url, requests.slice(0, size), size),
      ...rpc<T>(url, requests.slice(size), size),
    ];
  const replies = json<Array<{ id: number; result?: T; error?: unknown }>>(
    url,
    requests.map((r, id) => ({ jsonrpc: "2.0", id, ...r })),
  );
  if (!Array.isArray(replies))
    throw new Error(`${url} refused the batch: ${JSON.stringify(replies)}`);
  return requests.map((r, id) => {
    const reply = replies.find((x) => x.id === id);
    if (reply?.result === undefined || reply.result === null)
      throw new Error(`${r.method}: ${JSON.stringify(reply?.error)}`);
    return reply.result;
  });
}

export async function feeds(): Promise<void> {
  chainlink();
  await ampleforth();
}

/** How BEA's new base year reached a live contract, from that contract's own event logs. */
async function ampleforth(): Promise<void> {
  const { url, date, quote } = NEW_BASE_YEAR;
  const { sha256, text } = await document(url);
  if (!text.replace(/\s+/g, " ").includes(quote)) throw new Error(`${url} doesn't say “${quote}”`);
  const { source, batch, policy, token, governor, created, executed, runs } = AMPLEFORTH;
  const hex = (n: number) => `0x${n.toString(16)}`;
  const at = (block: number, address: string[], topics: string[]): Request => ({
    method: "eth_getLogs",
    params: [{ address, topics: [topics], fromBlock: hex(block), toBlock: hex(block) }],
  });
  const [made, done, ...daily] = rpc<Log[]>(
    source,
    [
      at(created, [governor], [EVENTS.created]),
      at(executed, [governor], [EVENTS.executed]),
      ...runs.map((b) => at(b, [policy, token], [EVENTS.run, EVENTS.corrected, EVENTS.supply])),
    ],
    batch,
  );
  if (made?.length !== 1 || done?.length !== 1)
    throw new Error("the proposal's logs aren't in the blocks they were in");
  const numbers = [created, executed, ...runs].map(hex);
  const blocks = rpc<{ timestamp: string }>(
    source,
    numbers.map((n) => ({ method: "eth_getBlockByNumber", params: [n, false] })),
    batch,
  );
  const times = new Map(
    numbers.map((n, i) => [n, isoSeconds(Number(blocks[i]!.timestamp) * 1000)]),
  );
  const timeOf = (block: string) => times.get(hex(Number(block))) ?? "";
  const on = { source, policy, token, governor, bea: { url, sha256, date, quote } };
  const found = toRevisionCase(
    on,
    { created: made[0]!, executed: done[0]!, runs: daily.flat() },
    timeOf,
    isoSeconds(),
  );
  write("feeds/ampleforth-bea-revision.json", found);
  console.log(
    `Ampleforth: ${found.wrong.runs} runs aimed at $${found.wrong.target} instead of $${found.wrong.corrected}, ${found.needless.runs} of them added ${found.needless.ampl} AMPL`,
  );
}

/** Every round of the feed, and which of them were revisions. */
function chainlink(): void {
  const call = (data: string) => ({ method: "eth_call", params: [{ to: FEED, data }, "latest"] });
  const ask = (requests: Request[]) => rpc<string>(ETHEREUM, requests);
  // description(), decimals(), latestRoundData()
  const [chain, block, description, decimals, latest] = ask([
    { method: "eth_chainId", params: [] },
    { method: "eth_blockNumber", params: [] },
    call("0x7284e416"),
    call("0x313ce567"),
    call("0xfeaf968c"),
  ]) as [string, string, string, string, string];
  if (Number(chain) !== 1 || words(decimals)[0] !== 1n)
    throw new Error("this isn't the one-decimal feed on Ethereum mainnet");
  // getRoundData(uint80)
  const rounds = ask(
    Array.from({ length: decodeRound(latest).round }, (_, i) =>
      call(`0x9a6fc8f5${((1n << 64n) | BigInt(i + 1)).toString(16).padStart(64, "0")}`),
    ),
  ).map(decodeRound);
  const history: FeedHistory = {
    retrieved_at: isoSeconds(),
    source: ETHEREUM,
    proxy: FEED,
    description: abiString(description),
    read_at_block: Number(block),
    rounds: matchRounds(rounds, releases),
  };
  write("feeds/chainlink-us-gdp.json", history);
  console.log(
    `${history.description}: ${history.rounds.length} rounds, ${history.rounds.filter((r) => r.change === "revision").length} of them revisions`,
  );
}
