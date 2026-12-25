/** Opens a market and places its bets, never twice: a rerun continues where the last run stopped. */
import type { Terms } from "@first-print/bindings/market";
import type { Policy } from "@first-print/bindings/oracle";
import { marketClient, type MarketClient } from "./clients";
import type { DeploymentFile } from "./deployments";
import { eventTx } from "./events";
import type { Keys } from "./keys";
import type { Net } from "./network";
import { policyText, type MarketRecord } from "./records";
import type { Log } from "./stack";
import { nativeSac, read, send, type TxRecord } from "./tx";

export interface MarketSpec {
  name: string;
  question: string;
  series: string;
  period: number;
  policy: Policy;
  cmp: "Gt" | "Gte" | "Lt" | "Lte";
  threshold: bigint;
  scale: number;
  bettingClosesAt: bigint;
  resolveBy: bigint;
  bets: Array<{ role: string; side: "Yes" | "No"; amount: bigint }>;
}

interface MarketRun {
  net: Net;
  keys: Keys;
  file: DeploymentFile;
  spec: MarketSpec;
  /** Who creates the market: the admin, unless another role is named. */
  creatorRole?: string;
  log: Log;
}

/**
 * Creates the market (once), then places each bet that isn't placed yet, one
 * per role, at the same time. A transaction can go through although its answer
 * gets lost, so whatever the file doesn't have is looked up on chain first.
 */
export async function openMarket(opts: MarketRun): Promise<MarketRecord> {
  const { file, spec, log } = opts;
  const known = file.data.markets.find((x) => x.name === spec.name);
  if (known) log(`market ${spec.name}: already created as #${known.id}`);
  const m = known ?? (await createMarket(opts));
  // Every bet comes to its end before a failure is reported, so none of them goes through
  // unrecorded.
  const bets = await Promise.allSettled(spec.bets.map((b) => placeBet(opts, m, b)));
  const failed = bets.find((b) => b.status === "rejected");
  if (failed) throw failed.reason;
  return m;
}

async function createMarket(opts: MarketRun): Promise<MarketRecord> {
  const { net, keys, file, spec, log } = opts;
  const creator = keys.keypair(opts.creatorRole ?? "admin");
  const client = marketClient(net, file.contract("market").id, creator);
  const terms: Terms = {
    oracle: file.contract("oracle").id,
    series: spec.series,
    period: spec.period,
    policy: spec.policy,
    cmp: { tag: spec.cmp, values: undefined },
    threshold: spec.threshold,
    scale: spec.scale,
    token: file.data.native_sac ?? nativeSac(net),
    betting_closes_at: spec.bettingClosesAt,
    resolve_by: spec.resolveBy,
    question: spec.question,
  };
  const label = `create market ${spec.name}`;
  let id = await findMarket(client, file.data.markets, creator.publicKey(), terms);
  let record: TxRecord;
  if (id === undefined)
    ({ record, result: id } = await send(
      net,
      label,
      client.create({ creator: creator.publicKey(), terms }),
    ));
  else record = await sentEarlier(net, file, client.createdEventFilter({ id }), label);
  const m: MarketRecord = {
    name: spec.name,
    id: Number(id),
    question: spec.question,
    series: spec.series,
    period: spec.period,
    policy: policyText(spec.policy),
    cmp: spec.cmp,
    threshold: spec.threshold.toString(),
    betting_closes_at: Number(spec.bettingClosesAt),
    resolve_by: Number(spec.resolveBy),
    create_tx: record.hash,
    bets: [],
    claims: [],
  };
  file.data.markets.push(m);
  file.record(record);
  log(`market ${spec.name}: created as #${id} in ${record.hash}`);
  return m;
}

/**
 * The number of a market that an earlier run created without hearing back. It can only come after
 * those in our file.
 */
async function findMarket(
  client: MarketClient,
  known: readonly MarketRecord[],
  creator: string,
  terms: Terms,
): Promise<bigint | undefined> {
  const count = await read("market_count", client.market_count());
  for (let id = BigInt(1 + Math.max(-1, ...known.map((m) => m.id))); id < count; id++) {
    const m = await read("market", client.market({ id }));
    if (m.creator === creator && sameTerms(m.terms, terms)) return id;
  }
  return undefined;
}

/** The contract gives its fields in an order of its own. */
function sameTerms(a: Terms, b: Terms): boolean {
  const text = (v: unknown) =>
    JSON.stringify(v, (_, x: unknown) => (typeof x === "bigint" ? x.toString() : x));
  return (Object.keys(b) as Array<keyof Terms>).every((k) => text(a[k]) === text(b[k]));
}

/** The transaction of an earlier run whose answer got lost, by the event it left. */
async function sentEarlier(
  net: Net,
  file: DeploymentFile,
  topics: string[],
  label: string,
): Promise<TxRecord> {
  const tx = await eventTx(net, file.contract("market").id, topics, label);
  if (!tx)
    throw new Error(
      `${label}: it's on chain already, but the network has forgotten the transaction`,
    );
  return tx;
}

async function placeBet(
  opts: MarketRun,
  m: MarketRecord,
  bet: MarketSpec["bets"][number],
): Promise<void> {
  const { net, keys, file, spec, log } = opts;
  const { role, side, amount } = bet;
  if (m.bets.some((x) => x.role === role)) return log(`bet ${role}: already placed`);
  const user = keys.keypair(role);
  const client = marketClient(net, file.contract("market").id, user);
  const who = { user: user.publicKey(), id: BigInt(m.id) };
  const label = `bet ${role} ${side} on ${spec.name}`;
  const { yes, no } = await read("position", client.position(who));
  const [staked, opposite] = side === "Yes" ? [yes, no] : [no, yes];
  if (opposite > 0n || (staked > 0n && staked !== amount))
    throw new Error(`${label}: ${role} has another stake there already`);
  const record =
    staked > 0n
      ? await sentEarlier(net, file, client.betEventFilter(who), label)
      : (
          await send(
            net,
            label,
            client.bet({ ...who, side: { tag: side, values: undefined }, amount }),
          )
        ).record;
  m.bets.push({ role, side, amount: amount.toString(), tx: record.hash });
  m.bets.sort(
    (x, y) =>
      spec.bets.findIndex((s) => s.role === x.role) - spec.bets.findIndex((s) => s.role === y.role),
  );
  file.record(record);
  log(`bet ${role} ${side} ${amount} stroops: ${record.hash}`);
}
