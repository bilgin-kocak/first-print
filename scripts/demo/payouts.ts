/**
 * Chapters 5c, 6 and the end of 4d: everyone is paid what the figures say, or refunded when there
 * is no figure to pay on.
 */
import type { Policy } from "@first-print/bindings/oracle";
import {
  feedClient,
  oracleClient,
  payNote,
  read,
  settleCover,
  settleHedge,
  settleSwap,
  settledAnswer,
  settledOutcome,
  type MarketRecord,
} from "@first-print/chain";
import { ruleOnChallenge, settleAndClaim } from "@first-print/watcher";
import {
  FEED_TENTH,
  GDP,
  REVISION,
  bpsPct,
  named,
  pct,
  section,
  step,
  waitUntil,
  xlm,
  type Demo,
} from "./context";

/** Settles a market, asking again for up to two minutes, and pays everybody it owes. */
async function settle(
  d: Demo,
  n: string,
  name: string,
  because: (m: MarketRecord) => string,
): Promise<void> {
  const m = named(d.file.data.markets, name);
  await settleAndClaim(d, m, { waitUntil: Date.now() + 120_000 });
  const outcome = settledOutcome(m);
  if (!outcome) throw new Error(`market #${m.id} can't be settled yet`);
  step(d, n, `Market #${m.id} [${m.name}]`, `${outcome}${because(m)}`, m.settle?.tx);
  for (const c of m.claims)
    step(
      d,
      n,
      `  ${c.role} ${outcome === "VOID" ? "refunded from" : "claims"} market #${m.id}`,
      xlm(c.amount),
      c.tx,
    );
}

export async function refundCancelled(d: Demo): Promise<void> {
  section("5c", "The market that named the cancelled estimate refunds everyone at once");
  await settle(d, "5c", "D-cancelled-estimate", () => ": the number it named will never exist");
}

export async function settleMarkets(d: Demo): Promise<void> {
  section("6", "Settlement after the challenge window");
  const { series, period, label } = d.file.data.vintages.at(-1)!;
  const oracle = d.file.contract("oracle");
  const { vintages } = await read(
    "period",
    oracleClient(d.net, oracle.id).period({ series, period }),
  );
  await waitUntil(
    d,
    Number(vintages.at(-1)!.finalizes_at),
    `for the ${oracle.challenge_window} s challenge window (last proposal ${label} ${period})`,
  );
  for (const name of ["A-first-print", "B-second-estimate", "E-first-print-2025"]) {
    await settle(d, "6", name, (m) => {
      const a = settledAnswer(m)!;
      return ` on ${a.tag === "Ready" ? `${a.label} ${pct(a.value)}` : a.tag}`;
    });
  }
}

export async function payNotesAndSwap(d: Demo): Promise<void> {
  section("6b", "The two notes pay their coupons, and the swap pays the difference between them");
  const coupon = async (name: string, policy: Policy) => {
    const note = named(d.file.require("notes"), name);
    const { answer, coupon_bps, amount, tx } = await payNote({ ...d, note, policy });
    step(
      d,
      "6b",
      `Note on ${note.policy} pays its holder`,
      `${bpsPct(coupon_bps)} on ${answer.label} ${pct(answer.value)}: ${xlm(amount)}`,
      tx,
    );
    return BigInt(amount);
  };
  const onFirst = await coupon("first-print", REVISION.from);
  const onSecond = await coupon("second-estimate", REVISION.to);
  const { from, to, amount, tx } = await settleSwap({
    ...d,
    ...REVISION,
    swap: named(d.file.require("swaps"), "first-to-second"),
  });
  const both = onFirst + BigInt(amount);
  const same = both === onSecond ? ", the same as the second note paid" : "";
  step(
    d,
    "6b",
    `Swap pays the first note's holder the revision, ${pct(from.value)} to ${pct(to.value)}`,
    `${xlm(amount)}; with that coupon ${xlm(both)}${same}`,
    tx,
  );
}

export async function settleStellarHedge(d: Demo): Promise<void> {
  section(
    "6c",
    "The market another author wrote settles on the same two estimates, through the feed",
  );
  await waitUntil(
    d,
    Math.max(...d.file.require("hedge").markets.map((m) => m.resolves_from)),
    "for its markets to be resolvable",
  );
  const { markets } = await settleHedge(d);
  for (const { id, asset, resolve, claims } of markets) {
    const { status, price, tx } = resolve!;
    const side = { ResolvedYes: "YES", ResolvedNo: "NO" }[status] ?? status;
    step(
      d,
      "6c",
      `Stellar Hedge market #${id} on ${asset}`,
      `${side} at ${pct(BigInt(price) / FEED_TENTH)}`,
      tx,
    );
    for (const c of claims) step(d, "6c", `  ${c.role} claims it`, xlm(c.amount), c.tx);
  }
  const disputed = await read(
    "lastprice",
    feedClient(d.net, d.file.contract("feed").id).lastprice({
      asset: { tag: "Other", values: ["20262_ADV"] },
    }),
  );
  if (disputed) throw new Error(`the feed has a price for a disputed estimate: ${disputed.price}`);
  step(
    d,
    "6c",
    "The feed's price for the disputed Q2 2026 advance estimate",
    "none: no contract can settle on it through the feed",
  );
}

export async function payCover(d: Demo): Promise<void> {
  section("7c", "The cover pays: a later jobs figure changed the answer");
  const cover = await settleCover({
    ...d,
    cover: named(d.file.require("covers"), "june-2025-jobs"),
  });
  step(d, "7c", `Cover on "${cover.question}"`, cover.settle!.outcome, cover.settle!.tx);
  for (const p of cover.paid) step(d, "7c", `  ${p.role} is paid`, xlm(p.amount), p.tx);
}

export async function refundChallenged(d: Demo): Promise<void> {
  section("4d", "The challenged market refunds everyone");
  await waitUntil(
    d,
    named(d.file.data.markets, "C-challenged").resolve_by,
    "for Market C's resolve_by while its value stays disputed",
  );
  await settle(d, "4d", "C-challenged", () => ": nobody is paid on a disputed value");
  step(
    d,
    "4d",
    "Admin resolves the dispute (keep = false)",
    "record voided, challenger's bond refunded",
    await ruleOnChallenge(d, { series: GDP, period: 20262, label: "ADV" }, false),
  );
}
