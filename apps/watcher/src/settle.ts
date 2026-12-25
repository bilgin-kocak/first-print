/**
 * Settles our markets and claims what they owe us. The chain decides what is
 * still to do. A call can go through although its answer gets lost, so a run
 * that was cut off is just repeated: what it finds done, it only writes down.
 */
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
  const { file, net, keys, log } = ctx;
  const contract = file.contract("market").id;
  const id = BigInt(m.id);
  const reader = marketClient(net, contract);
  const ask = () => read("market", reader.market({ id }));
  let market = await ask();

  while (!m.settle) {
    const label = `settle market #${m.id}`;
    let tx: TxRecord | undefined;
    if (market.state.tag === "Open") {
      try {
        tx = (
          await send(net, label, marketClient(net, contract, keys.keypair("admin")).settle({ id }))
        ).record;
        file.record(tx);
      } catch (e) {
        if (!(e instanceof ContractCallError && e.contractError === "NotReady")) throw e;
        if (!opts.waitUntil || Date.now() + ASK_AGAIN_MS > opts.waitUntil) {
          log(`market #${m.id}: not ready to settle yet (NotReady)`);
          return;
        }
        await sleep(ASK_AGAIN_MS);
      }
      if (!tx) {
        market = await ask();
        continue;
      }
      market = await askUntil(ask, (now) => now.state.tag !== "Open");
    } else {
      // By an earlier run, or by somebody else: anyone may settle a market.
      tx = await eventTx(net, contract, reader.settledEventFilter({ id }), label);
    }
    m.settle = {
      state: showJson(market.state),
      answer: showJson(market.answer),
      ...(tx ? { tx: tx.hash } : {}),
    };
    file.save();
    log(
      `market #${m.id} settled: ${m.settle.state}, oracle answer ${m.settle.answer}; ${tx ? txLine(tx) : "transaction unknown"}`,
    );
  }

  const { state } = market;
  const owed = m.bets.filter(
    (b) => state.tag === "Void" || (state.tag === "Resolved" && state.values[0].tag === b.side),
  );
  for (const { role } of owed) {
    if (m.claims.some((c) => c.role === role)) continue;
    const label = `claim market #${m.id} for ${role}`;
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
      `${role} claimed ${amount} stroops from market #${m.id}; ${tx ? txLine(tx) : "transaction unknown"}`,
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
  const failed: string[] = [];
  for (const m of markets) {
    await settleAndClaim(ctx, m, { waitUntil }).catch((e: Error) =>
      failed.push(`market #${m.id}: ${e.message}`),
    );
  }
  if (failed.length) throw new Error(failed.join("; "));
}
