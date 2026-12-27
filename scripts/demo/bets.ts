/** Chapters 1 to 3: the contracts, and everything that is agreed before any figure is on chain. */
import { COMMERCE_ACCOUNT, SERIES } from "@first-print/core";
import {
  DEMO_PARAMS,
  buyCover,
  deployCover,
  deployFeed,
  deployStack,
  fundAccounts,
  issueNote,
  noteClient,
  openCover,
  openHedge,
  openMarket,
  openSwap,
  type MarketSpec,
  type NoteSpec,
} from "@first-print/chain";
import { fetchJson, paths, readJson, type PostingsFile } from "@first-print/watcher";
import { COVERED, juneJobsCover } from "../june-jobs-cover";
import {
  FEED_TENTH,
  FIRST_PRINT,
  GDP,
  Q3_2025,
  REVISION,
  ROLES,
  XLM,
  bpsPct,
  estimate,
  named,
  nowSeconds,
  rejected,
  section,
  step,
  xlm,
  type Demo,
} from "./context";

const bets = (yes: bigint, no: bigint): MarketSpec["bets"] => [
  { role: "bettor-yes", side: "Yes", amount: yes * XLM },
  { role: "bettor-no", side: "No", amount: no * XLM },
];
/**
 * Two minutes from now: the last of a chapter's bets lands after half a minute, or later on a busy
 * network.
 */
const closesSoon = () => BigInt(nowSeconds() + 120);
const inAnHour = () => BigInt(nowSeconds() + 3600);

async function open(d: Demo, n: string, spec: MarketSpec): Promise<void> {
  const m = await openMarket({ ...d, spec });
  const [yes, no] = m.bets;
  step(
    d,
    n,
    `Market #${m.id} "${spec.question}" [${spec.name}]`,
    `opened; YES ${xlm(yes!.amount)}, NO ${xlm(no!.amount)}`,
    m.create_tx,
  );
}

export async function commerceAccount(d: Demo): Promise<void> {
  section("1", "The Commerce Department's account on Stellar mainnet");
  const page = await fetchJson<{
    _embedded: { records: Array<{ source_account: string; memo_type: string }> };
  }>(`${d.horizon}/accounts/${COMMERCE_ACCOUNT}/transactions?order=desc&limit=200`);
  const latest = page._embedded.records;
  const own = latest.filter(
    (r) => r.source_account === COMMERCE_ACCOUNT && r.memo_type === "hash",
  ).length;
  step(
    d,
    "1",
    `Latest ${latest.length} transactions on ${COMMERCE_ACCOUNT}`,
    `${own} sent by Commerce with a hash memo, ${latest.length - own} from other accounts (spam)`,
  );
  const { postings } = readJson<PostingsFile>(paths(d.root).postings);
  d.log(
    `official postings in fixtures/commerce/postings.json: ${postings.length} (rescan with \`pnpm fp scan\`)`,
  );
}

export async function deploy(d: Demo): Promise<void> {
  section("2", "A fresh demo deployment (30 s challenge window)");
  await fundAccounts(d.net, d.keys, ROLES, d.log);
  await deployStack({ ...d, params: DEMO_PARAMS, series: Object.values(SERIES) });
  const [oracle, market] = [d.file.contract("oracle"), d.file.contract("market")];
  step(d, "2", "Oracle deployed", oracle.id, oracle.deploy_tx);
  step(d, "2", "Market contract deployed", market.id, market.deploy_tx);
}

export async function openMarkets(d: Demo): Promise<void> {
  section(
    "3",
    "Two identical questions, two settlement policies; bets placed before any value is on chain",
  );
  const q = "Was Q3 2026 real GDP growth above 4.0%?";
  const closes = closesSoon();
  const all = { series: GDP, scale: 1, bettingClosesAt: closes };
  const same = {
    ...all,
    period: 20263,
    cmp: "Gt",
    threshold: 40n,
    resolveBy: inAnHour(),
    bets: bets(50n, 50n),
  } as const;
  await open(d, "3", {
    ...same,
    name: "A-first-print",
    question: `${q} (first print)`,
    policy: REVISION.from,
  });
  await open(d, "3", {
    ...same,
    name: "B-second-estimate",
    question: `${q} (second estimate)`,
    policy: REVISION.to,
  });
  await open(d, "3", {
    ...all,
    name: "C-challenged",
    question: "Was Q2 2026 real GDP growth at least 1.0% in the advance estimate?",
    period: 20262,
    policy: estimate("ADV"),
    cmp: "Gte",
    threshold: 10n,
    resolveBy: closes + 120n,
    bets: bets(30n, 20n),
  });
}

export async function issueNotesAndSwap(d: Demo): Promise<void> {
  section(
    "3b",
    "Two notes with the same terms except the policy; each holds its issuer's money for the largest coupon",
  );
  const principal = 1000n * XLM;
  const fallbackAt = inAnHour();
  const same = { period: 20263, baseBps: 100n, capBps: 1000n, principal, fallbackAt };
  const notes: NoteSpec[] = [
    { ...same, name: "first-print", policy: REVISION.from },
    { ...same, name: "second-estimate", policy: REVISION.to },
  ];
  for (const spec of notes) {
    const n = await issueNote({ ...d, wasm: d.wasm.note, spec });
    const deposit = (principal * spec.capBps) / 10_000n;
    step(
      d,
      "3b",
      `GDP-linked note on ${n.policy}: ${xlm(principal)}, coupon ${bpsPct(n.base_bps)} + Q3 2026 growth`,
      `issued; ${xlm(deposit)} paid in by the issuer`,
      n.issue_tx,
    );
  }
  const spec = {
    ...REVISION,
    name: "first-to-second",
    period: 20263,
    long: "holder",
    short: "issuer",
    notional: principal,
    capBps: 500n,
    fallbackAt,
  };
  const swap = await openSwap({ ...d, wasm: d.wasm.swap, spec });
  step(
    d,
    "3b",
    `Swap on the revision between them, ${swap.from} to ${swap.to}, on ${xlm(principal)}`,
    "open; signed by both sides, and each paid in 50 XLM",
    swap.open_tx,
  );
  const early = await rejected(
    "coupon before the release",
    noteClient(d.net, named(d.file.require("notes"), "first-print").id).coupon_bps(),
  );
  step(
    d,
    "3b",
    "Ask the first note for its coupon before any estimate is on chain",
    `refused by the contract: ${early}`,
  );
}

export async function sellCover(d: Demo): Promise<void> {
  section("3e", "Cover: an account pays now to be paid if a later figure changes the answer");
  await deployCover({ ...d, wasm: d.wasm.cover });
  const cover = await openCover({ ...d, spec: juneJobsCover("issuer", inAnHour()) });
  step(
    d,
    "3e",
    `Cover for the first answer to "${cover.question}"`,
    `on offer; ${xlm(cover.limit)} paid in by its writer`,
    cover.open_tx,
  );
  const bought = await buyCover({ ...d, cover, role: "holder", amount: COVERED });
  step(
    d,
    "3e",
    `${bought.role} buys ${xlm(bought.amount)} of it`,
    `costs ${xlm(bought.premium)}; pays if either of the next two figures changes the answer`,
    bought.tx,
  );
}

export async function openCancelledQuestion(d: Demo): Promise<void> {
  section("3c", "The question whose number was cancelled: Q3 2025, under both policies");
  const q = "Was Q3 2025 real GDP growth above 4.0%?";
  const same = {
    ...Q3_2025,
    scale: 1,
    cmp: "Gt",
    threshold: 40n,
    bettingClosesAt: closesSoon(),
    resolveBy: inAnHour(),
    bets: bets(50n, 50n),
  } as const;
  await open(d, "3c", {
    ...same,
    name: "D-cancelled-estimate",
    question: `${q} (advance estimate)`,
    policy: estimate("ADV"),
  });
  await open(d, "3c", {
    ...same,
    name: "E-first-print-2025",
    question: `${q} (first print)`,
    policy: FIRST_PRINT,
  });
}

export async function openStellarHedge(d: Demo): Promise<void> {
  section(
    "3d",
    "The same question in a market another author wrote for token prices, Stellar Hedge",
  );
  const feed = await deployFeed({ ...d, wasm: d.wasm.feed, series: GDP, firstPeriod: 20261 });
  step(d, "3d", "The oracle's GDP series as a SEP-40 price feed", feed.id, feed.deploy_tx);
  const spec = {
    assets: ["20263_FIRST_PRINT", "20263_SECOND"],
    threshold: 40n * FEED_TENTH,
    stakes: bets(50n, 50n),
  };
  const hedge = await openHedge({ ...d, spec });
  step(
    d,
    "3d",
    "Stellar Hedge's market contract, deployed from its author's published code",
    hedge.market.id,
    hedge.market.deploy_tx,
  );
  for (const m of hedge.markets)
    step(
      d,
      "3d",
      `Stellar Hedge market #${m.id}: is ${m.asset} above 4.0?`,
      "opened; YES 50 XLM, NO 50 XLM",
      m.create_tx,
    );
}
