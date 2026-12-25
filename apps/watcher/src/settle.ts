/**
 * Settles our markets and claims what they owe us. The chain decides what is
 * still to do. A call can go through although its answer gets lost, so a run
 * that was cut off is just repeated: what it finds done, it only writes down.
 */
import type { Market } from "@first-print/bindings/market";
import {
  ContractCallError,
  askUntil,
  eventTx,
  marketClient,
  payout,
  read,
  send,
  type MarketRecord,
  type TxRecord,
} from "@first-print/chain";
import { showJson, txLine, type OpsContext } from "./ops";

const ASK_AGAIN_MS = 10_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

const isSettled = (m: Market) => m.state.tag !== "Open";

/**
 * Settles one recorded market, asking again until `waitUntil` while the
 * contract isn't ready, then claims for every winning bet, or for every bet
 * when the market is void.
 */
export async function settleAndClaim(
  ctx: OpsContext,
  m: MarketRecord,
  opts: { waitUntil?: number } = {},
): Promise<void> {
  const market = await settle(ctx, m, opts.waitUntil ?? 0);
  if (market) await claim(ctx, m, market);
}

/** The settled market, written down. Nothing while its contract isn't ready. */
async function settle(
  { file, net, keys, log }: OpsContext,
  m: MarketRecord,
  waitUntil: number,
): Promise<Market | undefined> {
  const contract = file.contract("market").id;
  const id = BigInt(m.id);
  const label = `settle market #${id}`;
  const reader = marketClient(net, contract);
  const ask = () => read("market", reader.market({ id }));
  let market = await ask();
  if (m.settle) return market;

  let tx: TxRecord | undefined;
  while (!isSettled(market)) {
    try {
      const sender = marketClient(net, contract, keys.keypair("admin"));
      tx = (await send(net, label, sender.settle({ id }))).record;
      file.record(tx);
    } catch (e) {
      const refused = e instanceof ContractCallError ? e.contractError : undefined;
      if (refused === "NotReady") {
        if (Date.now() + ASK_AGAIN_MS > waitUntil) {
          log(`market #${id}: not ready to settle yet (NotReady)`);
          return undefined;
        }
        await sleep(ASK_AGAIN_MS);
        market = await ask();
        continue;
      }
      // Anyone may settle a market. Somebody was faster.
      if (refused !== "AlreadySettled") throw e;
    }
    market = await askUntil(ask, isSettled);
  }
  // Without a transaction of ours, an earlier run or somebody else settled it.
  tx ??= await eventTx(net, contract, reader.settledEventFilter({ id }), label);
  m.settle = {
    state: showJson(market.state),
    answer: showJson(market.answer),
    ...(tx ? { tx: tx.hash } : {}),
  };
  file.save();
  log(
    `market #${id} settled: ${m.settle.state}, oracle answer ${m.settle.answer}; ${tx ? txLine(tx) : "transaction unknown"}`,
  );
  return market;
}

/** Claims for each bet of ours that the settled market owes something, unless that is done. */
async function claim(
  { file, net, keys, log }: OpsContext,
  m: MarketRecord,
  market: Market,
): Promise<void> {
  const contract = file.contract("market").id;
  const id = BigInt(m.id);
  const reader = marketClient(net, contract);
  const { state } = market;
  const owed = m.bets.filter(
    (b) => state.tag === "Void" || (state.tag === "Resolved" && state.values[0].tag === b.side),
  );
  for (const { role } of owed) {
    if (m.claims.some((c) => c.role === role)) continue;
    const label = `claim market #${id} for ${role}`;
    const user = keys.keypair(role);
    const who = { user: user.publicKey(), id };
    const position = await read("position", reader.position(who));
    let tx: TxRecord | undefined;
    let amount = payout(market, position);
    if (position.claimed) tx = await eventTx(net, contract, reader.claimedEventFilter(who), label);
    else {
      const sent = await send(net, label, marketClient(net, contract, user).claim(who));
      tx = sent.record;
      amount = sent.result;
    }
    m.claims.push({ role, amount: amount.toString(), ...(tx ? { tx: tx.hash } : {}) });
    if (tx) file.record(tx);
    else file.save();
    log(
      `${role} claimed ${amount} stroops from market #${id}; ${tx ? txLine(tx) : "transaction unknown"}`,
    );
  }
}

/**
 * Settles each of these markets that its contract lets it settle. One that fails doesn't hold up
 * the others.
 */
export async function settleAll(
  ctx: OpsContext,
  markets: readonly MarketRecord[],
  waitUntil?: number,
): Promise<void> {
  const failed: Error[] = [];
  for (const m of markets) {
    await settleAndClaim(ctx, m, { waitUntil }).catch((cause: Error) =>
      failed.push(new Error(`market #${m.id}: ${cause.message}`, { cause })),
    );
  }
  if (failed.length) throw new AggregateError(failed, failed.map((e) => e.message).join("; "));
}
