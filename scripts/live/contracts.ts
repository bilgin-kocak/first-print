/** The accounts and the contracts of the live deployment. */
import { SERIES } from "@first-print/core";
import {
  ACCOUNT_ROLES,
  ContractCallError,
  LIVE_PARAMS,
  buyCover,
  deployAid,
  deployCover,
  deployFeed,
  deployStack,
  feedClient,
  fundAccounts,
  ledgerTime,
  loadBuiltWasm,
  openAid,
  openCover,
  payAid,
  send,
  settleCover,
} from "@first-print/chain";
import { COVERED, juneJobsCover } from "../june-jobs-cover";
import { AID_ROLES, stormAid } from "../storm-aid";
import { loadStormIndex } from "../storm-fixtures";
import { log, open, root, type Opts } from "./context";

export async function accounts(o: Opts) {
  const { file, net, keys } = open(o, true);
  file.data.accounts = await fundAccounts(net, keys, ACCOUNT_ROLES, log);
  file.save();
}

export async function deploy(o: Opts) {
  const ctx = open(o, true);
  await fundAccounts(ctx.net, ctx.keys, ["admin"], log);
  await deployStack({
    ...ctx,
    wasm: loadBuiltWasm(root),
    params: LIVE_PARAMS,
    series: [SERIES.US_REAL_GDP_SAAR, SERIES.US_PAYEMS_CHG],
  });
}

/**
 * The live oracle's GDP series as a SEP-40 price feed, for contracts that read
 * prices. Its readers only simulate calls, which doesn't renew its storage, and
 * testnet archives a new contract after a week. The call sent here keeps the
 * feed for four months. Run the command again before they are over.
 */
export async function feed(o: Opts) {
  const ctx = open(o);
  const { file, net, keys } = ctx;
  const series = SERIES.US_REAL_GDP_SAAR.id;
  const firstPeriod = Math.min(
    ...file.data.vintages.filter((v) => v.series === series).map((v) => v.period),
  );
  const feed = await deployFeed({ ...ctx, wasm: loadBuiltWasm(root).feed, series, firstPeriod });
  const { record } = await send(
    net,
    "renew feed",
    feedClient(net, feed.id, keys.keypair("admin")).config(),
  );
  file.record(record);
  log(`feed ${feed.id}: renewed in ${record.hash}`);
}

/** Deploys the cover contract and plays one offer to its end, which also keeps both from expiring. */
export async function cover(o: Opts) {
  const ctx = open(o);
  await deployCover({ ...ctx, wasm: loadBuiltWasm(root).cover });
  const until = BigInt((await ledgerTime(ctx.net)) + 3_600);
  const cover = await openCover({ ...ctx, spec: juneJobsCover("bettor-no", until) });
  await buyCover({ ...ctx, cover, role: "bettor-yes", amount: COVERED }).catch((e: unknown) => {
    // An earlier run stopped before anybody bought. The writer gets its money back all the same.
    if (!(e instanceof ContractCallError && e.contractError === "SalesClosed")) throw e;
    ctx.log(`cover ${cover.name}: nobody bought before sales closed`);
  });
  await settleCover({ ...ctx, cover });
}

/**
 * Deploys the aid contract, and pays aid for each of these storms. Both figures have to be final by
 * then, so one call decides both parts.
 */
export async function aid(o: Opts) {
  const ctx = open(o);
  await deployAid({ ...ctx, wasm: loadBuiltWasm(root).aid });
  await fundAccounts(ctx.net, ctx.keys, AID_ROLES, log);
  const fallbackAt = BigInt((await ledgerTime(ctx.net)) + 3_600);
  const storms = new Map(loadStormIndex(root).entries.map((e) => [e.period, e]));
  for (const storm of storms.values())
    await payAid({ ...ctx, aid: await openAid({ ...ctx, spec: stormAid(storm, fallbackAt) }) });
}
