/**
 * pnpm demo: the SPEC §2 story in one command on a fresh deployment.
 * WRITE_NETWORK=testnet (default) or local (`pnpm demo:local`). Keys are
 * random testnet keys in FP_KEYS_DIR (default .keys/); the live
 * FP_MASTER_SEED is never used here. Writes deployments/<network>.json.
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { COMMERCE_ACCOUNT, DEFAULT_HORIZON, SERIES, networkId, sha256, sha256Hex, utf8 } from "@first-print/core";
import {
  ACCOUNT_ROLES,
  ContractCallError,
  DEMO_PARAMS,
  DeploymentFile,
  Keys,
  deployFeed,
  deployStack,
  feedClient,
  fundAccounts,
  issueNote,
  loadBuiltWasm,
  marketClient,
  nativeSac,
  noteClient,
  openHedge,
  openMarket,
  openSwap,
  oracleClient,
  payNote,
  read,
  send,
  sendRefused,
  settleHedge,
  settleSwap,
  writeNetwork,
  type DemoStep,
  type MarketSpec,
  type NoteSpec,
  type TxRecord,
} from "@first-print/chain";
import {
  attest,
  fetchJson,
  gdpVintage,
  prepareGdp,
  proposeDocument,
  proposePayems,
  repoRoot,
  settleAndClaim,
  toContractInput,
  type OpsContext,
} from "@first-print/watcher";
import { recordView, renderResult, verifyPosting, type OracleRecordView } from "@first-print/cli";
import { loadLaborIndex } from "./labor-fixtures";

const root = repoRoot();
const horizon = process.env.HORIZON_PUBNET_URL ?? DEFAULT_HORIZON.pubnet;
const net = writeNetwork();
const keys = Keys.fromEnv({ root }, { ...process.env, FP_MASTER_SEED: "" });
const path = resolve(root, process.env.FP_DEPLOYMENT ?? `deployments/${net.name}.json`);
const ROLES = [...ACCOUNT_ROLES, "issuer", "holder"];
const XLM = 10_000_000n;
/** 0.1% in the feed's 14 decimals. */
const FEED_TENTH = 10n ** 13n;
const GDP = SERIES.US_REAL_GDP_SAAR.id;
const PAYEMS = SERIES.US_PAYEMS_CHG.id;
const Q3_2025 = SERIES.US_GDP_2025Q3.id;
const jobs = (v: bigint) => `${v > 0n ? "+" : ""}${v}K`;

const t = () => new Date().toISOString().slice(11, 19);
const log = (msg: string) => console.log(`  ${t()} ${msg}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const now = () => Math.floor(Date.now() / 1000);
const pct = (v: bigint) => `${v < 0n ? "-" : ""}${(v < 0n ? -v : v) / 10n}.${(v < 0n ? -v : v) % 10n}%`;
const bpsPct = (bps: number) => `${(bps / 100).toFixed(2)}%`;
const pdf = (name: string) => new Uint8Array(readFileSync(join(root, "fixtures/bea", name)));

const steps: DemoStep[] = [];
let file: DeploymentFile;

function section(n: string, title: string) {
  console.log(`\n${n}. ${title}`);
}

function step(n: string, what: string, outcome: string, tx?: TxRecord | string) {
  const hash = typeof tx === "string" ? tx : tx?.hash;
  const explorer = typeof tx === "string" ? net.explorerTx(tx) : tx?.explorer;
  steps.push({ step: n, what, outcome, ...(hash ? { tx: hash } : {}), ...(explorer ? { explorer } : {}) });
  file.data.demo_steps = steps;
  file.save();
  log(`${what}: ${outcome}${explorer ? `  ${explorer}` : hash ? `  ${hash}` : ""}`);
}

async function waitUntil(unix: number, why: string) {
  const ms = unix * 1000 - Date.now();
  if (ms <= 0) return;
  log(`waiting ${Math.ceil(ms / 1000)} s ${why}`);
  await sleep(ms + 1500);
}

/** Expects a contract call to be rejected in simulation and returns the error's name. */
async function rejected(what: string, call: Promise<unknown>): Promise<string> {
  try {
    await read(what, call as never);
  } catch (e) {
    if (e instanceof ContractCallError) return e.contractError;
    throw e;
  }
  throw new Error(`${what} was accepted; the demo expected the contract to reject it`);
}

/** Sends a call that the contract has to refuse and records the failed transaction. `like` reads the same entries. */
async function refused(label: string, role: string, call: Promise<unknown>, like: Promise<unknown>) {
  const tx = await sendRefused(net, label, keys.keypair(role), call as never, like as never);
  file.record(tx);
  return { tx, outcome: `rejected by the contract: ${tx.refused}` };
}

async function main() {
  console.log(`First Print demo on ${net.name} (${net.rpcUrl})`);
  const wasm = loadBuiltWasm(root, log);
  file = DeploymentFile.create(path, {
    kind: "demo",
    network: net.name,
    network_passphrase: net.passphrase,
    rpc_url: net.rpcUrl,
    key_source: keys.source,
    accounts: Object.fromEntries(ROLES.map((r) => [r, keys.publicKey(r)])),
    native_sac: nativeSac(net),
  });
  const ctx: OpsContext = { file, net, keys, horizon, root, log };

  section("1", "The Commerce Department's account on Stellar mainnet");
  const page = await fetchJson<{ _embedded: { records: Array<{ source_account: string; memo_type: string }> } }>(
    `${horizon}/accounts/${COMMERCE_ACCOUNT}/transactions?order=desc&limit=200`,
  );
  const recs = page._embedded.records;
  const own = recs.filter((r) => r.source_account === COMMERCE_ACCOUNT && r.memo_type === "hash").length;
  step("1", `Latest ${recs.length} transactions on ${COMMERCE_ACCOUNT}`, `${own} sent by Commerce with a hash memo, ${recs.length - own} from other accounts (spam)`);
  const postings = JSON.parse(readFileSync(join(root, "fixtures/commerce/postings.json"), "utf8")) as { postings: unknown[] };
  log(`official postings in fixtures/commerce/postings.json: ${postings.postings.length} (rescan with \`pnpm fp scan\`)`);

  section("2", "A fresh demo deployment (30 s challenge window)");
  await fundAccounts(net, keys, ROLES, log);
  const { oracle: oracleId } = await deployStack({ net, keys, file, wasm, params: DEMO_PARAMS, series: Object.values(SERIES), log });
  const c = file.require("contracts");
  step("2", "Oracle deployed", oracleId, c.oracle!.deploy_tx);
  step("2", "Market contract deployed", c.market!.id, c.market!.deploy_tx);

  section("3", "Two identical questions, two settlement policies; bets placed before any value is on chain");
  const t0 = now();
  // Two minutes from here: the last of these bets lands after half a minute, or later on a busy network.
  const closes = BigInt(t0 + 120);
  const q = "Was Q3 2026 real GDP growth above 4.0%?";
  const bets = (yes: bigint, no: bigint): MarketSpec["bets"] => [
    { role: "bettor-yes", side: "Yes", amount: yes * XLM },
    { role: "bettor-no", side: "No", amount: no * XLM },
  ];
  const base = { series: GDP, scale: 1, bettingClosesAt: closes, resolveBy: BigInt(t0 + 3600) };
  const specs: MarketSpec[] = [
    { ...base, name: "A-first-print", question: `${q} (first print)`, period: 20263, policy: { tag: "FirstPrint", values: undefined }, cmp: "Gt", threshold: 40n, bets: bets(50n, 50n) },
    { ...base, name: "B-second-estimate", question: `${q} (second estimate)`, period: 20263, policy: { tag: "Label", values: ["SECOND"] }, cmp: "Gt", threshold: 40n, bets: bets(50n, 50n) },
    {
      ...base,
      name: "C-challenged",
      question: "Was Q2 2026 real GDP growth at least 1.0% in the advance estimate?",
      period: 20262,
      policy: { tag: "Label", values: ["ADV"] },
      cmp: "Gte",
      threshold: 10n,
      resolveBy: closes + 120n,
      bets: bets(30n, 20n),
    },
  ];
  const open = async (n: string, s: MarketSpec) => {
    const m = await openMarket({ net, keys, file, spec: s, log });
    step(n, `Market #${m.id} "${s.question}" [${s.name}]`, `opened; YES ${s.bets[0]!.amount / XLM} XLM, NO ${s.bets[1]!.amount / XLM} XLM`, m.create_tx);
    return m;
  };
  for (const s of specs) await open("3", s);

  section("3b", "Two notes with the same terms except the policy; each holds its issuer's money for the largest coupon");
  const noteBase = { period: 20263, baseBps: 100n, capBps: 1000n, principal: 1000n * XLM, fallbackAt: BigInt(t0 + 3600) };
  const noteSpecs: NoteSpec[] = [
    { ...noteBase, name: "first-print", policy: { tag: "FirstPrint", values: undefined } },
    { ...noteBase, name: "second-estimate", policy: { tag: "Label", values: ["SECOND"] } },
  ];
  for (const spec of noteSpecs) {
    const n = await issueNote({ net, keys, file, wasm: wasm.note, spec, log });
    step("3b", `GDP-linked note on ${n.policy}: ${spec.principal / XLM} XLM, coupon ${bpsPct(n.base_bps)} + Q3 2026 growth`, `issued; ${(spec.principal * spec.capBps) / 10_000n / XLM} XLM paid in by the issuer`, n.issue_tx);
  }
  const revision = { from: noteSpecs[0]!.policy, to: noteSpecs[1]!.policy };
  const swap = await openSwap({
    net, keys, file, wasm: wasm.swap, log,
    spec: { ...revision, name: "first-to-second", period: 20263, long: "holder", short: "issuer", notional: noteBase.principal, capBps: 500n, fallbackAt: noteBase.fallbackAt },
  });
  step("3b", `Swap on the revision between them, ${swap.from} to ${swap.to}, on ${noteBase.principal / XLM} XLM`, "open; signed by both sides, and each paid in 50 XLM", swap.open_tx);
  const early = await rejected("coupon before the release", noteClient(net, file.data.notes![0]!.id).coupon_bps());
  step("3b", "Ask the first note for its coupon before any estimate is on chain", `refused by the contract: ${early}`);

  section("3c", "The question whose number was cancelled: Q3 2025, under both policies");
  const q25 = "Was Q3 2025 real GDP growth above 4.0%?";
  const closes25 = BigInt(now() + 120);
  const base25 = { ...base, series: Q3_2025, period: 20253, cmp: "Gt" as const, threshold: 40n, bettingClosesAt: closes25, bets: bets(50n, 50n) };
  const named = await open("3c", { ...base25, name: "D-cancelled-estimate", question: `${q25} (advance estimate)`, policy: { tag: "Label", values: ["ADV"] } });
  await open("3c", { ...base25, name: "E-first-print-2025", question: `${q25} (first print)`, policy: { tag: "FirstPrint", values: undefined } });

  section("3d", "The same question in a market another author wrote for token prices, Stellar Hedge");
  const feed = await deployFeed({ net, keys, file, wasm: wasm.feed, series: GDP, firstPeriod: 20261, log });
  step("3d", "The oracle's GDP series as a SEP-40 price feed", feed.id, feed.deploy_tx);
  const hedge = await openHedge({
    net, keys, file, root, log,
    spec: {
      assets: ["20263_FIRST_PRINT", "20263_SECOND"],
      threshold: 40n * FEED_TENTH,
      stakes: [{ role: "bettor-yes", side: "Yes", amount: 50n * XLM }, { role: "bettor-no", side: "No", amount: 50n * XLM }],
    },
  });
  step("3d", "Stellar Hedge's market contract, deployed from its author's published code", hedge.market.id, hedge.market.deploy_tx);
  for (const m of hedge.markets) step("3d", `Stellar Hedge market #${m.id}: is ${m.asset} above 4.0?`, "opened; YES 50 XLM, NO 50 XLM", m.create_tx);

  section("4a", "Tamper: an edited PDF");
  const second = pdf("gdp3q26-2nd.pdf");
  const edited = second.slice();
  edited[edited.length - 1] = edited.at(-1)! ^ 0x01;
  try {
    await prepareGdp(edited, { horizon, root });
    throw new Error("the edited PDF was accepted");
  } catch (e) {
    const msg = (e as Error).message;
    if (!msg.startsWith("refused")) throw e;
    step("4a", "Edited copy of gdp3q26-2nd.pdf (one byte)", `refused: sha256 ${sha256Hex(edited).slice(0, 16)}… matches no Commerce memo (the Nov 25 memo is ${sha256Hex(second).slice(0, 16)}…)`);
  }

  await waitUntil(Number(closes), "for betting on 2026 to close before any of its values is proposed");
  const oracle = oracleClient(net, oracleId, keys.keypair("admin"));

  section("5", "Government-anchored values, proposed through the full pipeline");
  const q2adv = await proposeDocument(ctx, pdf("gdp2q26-adv.pdf"), { name: "gdp2q26-adv.pdf" });
  if (q2adv.outcome.status !== "proposed") throw new Error("Q2 2026 ADV was already proposed");
  step("5", `Q2 2026 ADV = ${q2adv.extraction.valueText}%`, "proposed", q2adv.outcome.record);

  section("4d", "Tamper: challenge a value inside its window");
  const challenger = keys.keypair("challenger");
  const { record: chTx } = await send(
    net,
    "challenge Q2 2026 ADV",
    oracleClient(net, oracleId, challenger).challenge({
      challenger: challenger.publicKey(),
      series: GDP,
      period: 20262,
      label: "ADV",
      reason: sha256(utf8("demo: the challenger disputes the extraction")),
    }),
  );
  file.record(chTx);
  step("4d", "Q2 2026 ADV challenged with a 10 XLM bond", "Disputed: Market C cannot settle on it", chTx);

  for (const name of ["gdp3q26-adv.pdf", "gdp3q26-2nd.pdf", "gdp1q26-adv.pdf", "gdp1q26-2nd.pdf", "gdp1q26-3rd.pdf"]) {
    const r = await proposeDocument(ctx, pdf(name), { name });
    if (r.outcome.status === "proposed") {
      step("5", `${r.extraction.year}Q${r.extraction.quarter} ${r.extraction.label} = ${r.extraction.valueText}% (Commerce tx ${r.posting.tx_hash.slice(0, 10)}…)`, "proposed", r.outcome.record);
    }
  }

  section("5b", "Q3 2025: BEA cancelled the advance estimate and published an initial one instead");
  await waitUntil(Number(closes25), "for betting on Q3 2025 to close too");
  const { record: skipTx } = await send(net, "skip Q3 2025 ADV", oracle.skip_label({ series: Q3_2025, period: 20253, label: "ADV" }));
  file.record(skipTx);
  step("5b", "The admin marks the Q3 2025 advance estimate as cancelled", "skipped: the oracle answers Unavailable for it", skipTx);
  const ini = await proposeDocument(ctx, pdf("gdp3q25-ini.pdf"), { name: "gdp3q25-ini.pdf" });
  if (ini.outcome.status !== "proposed") throw new Error("Q3 2025 INITIAL was already proposed");
  step("5b", `2025Q3 ${ini.extraction.label} = ${ini.extraction.valueText}% (Commerce tx ${ini.posting.tx_hash.slice(0, 10)}…)`, "proposed", ini.outcome.record);

  // Attested-only (SPEC §3.4): June 2025 payrolls, from ALFRED vintages. No government hash exists.
  for (const e of loadLaborIndex(root).entries) {
    const csv = readFileSync(join(root, "fixtures/labor", e.file), "utf8");
    const r = await proposePayems(ctx, { label: e.label, period: e.period, csv, releasedAt: e.released_at_unix, sourceUrl: e.url });
    if (r.outcome.status === "proposed") {
      step("7b", `June 2025 payrolls ${e.label} = ${jobs(r.value)} (attested-only, ALFRED vintage ${e.vintage})`, "proposed", r.outcome.record);
    }
  }

  const last = file.data.vintages.at(-1)!;
  const final = now() + Number(DEMO_PARAMS.challengeWindow) + 2;

  section("5c", "The market that named the cancelled estimate refunds everyone at once");
  await settleAndClaim(ctx, named);
  step("5c", `Market #${named.id} [${named.name}]`, `${named.settle!.state.includes("Void") ? "VOID" : named.settle!.state}: the number it named will never exist`, named.settle!.tx);
  for (const cl of named.claims) step("5c", `  ${cl.role} refunded from market #${named.id}`, `${BigInt(cl.amount) / XLM} XLM`, cl.tx);

  section("4b", "Tamper: overwrite the advance estimate");
  const adv = await prepareGdp(pdf("gdp3q26-adv.pdf"), { horizon, root });
  const forged = { ...gdpVintage(adv.extraction, adv.docSha256, adv.posting), value: 41n };
  const ctxFor = (attempt: number, period: number) => ({ networkId: networkId(net.passphrase), oracle: oracleId, series: GDP, period, attempt });
  const sigsFor = (v: typeof forged, period: number, n: number) =>
    attest(keys.attestorSeeds().slice(0, n), ctxFor(0, period), v).sigs.map((s) => ({ index: s.index, sig: Buffer.from(s.sig) }));
  const q3 = { series: GDP, period: 20263 };
  const again = await refused("overwrite Q3 2026 ADV", "admin", oracle.propose({ ...q3, v: toContractInput(forged), sigs: sigsFor(forged, 20263, 3) }), oracle.period(q3));
  step("4b", "Re-propose Q3 ADV as 4.1%, signed by all three attestors", again.outcome, again.tx);

  section("4c", "Tamper: too few attestor signatures");
  const q2second = await prepareGdp(pdf("gdp2q26-2nd.pdf"), { horizon, root });
  const v2 = gdpVintage(q2second.extraction, q2second.docSha256, q2second.posting);
  const q2 = { series: GDP, period: 20262 };
  const one = await refused("propose Q2 2026 SECOND with one signature", "admin", oracle.propose({ ...q2, v: toContractInput(v2), sigs: sigsFor(v2, 20262, 1) }), oracle.period(q2));
  step("4c", "Propose Q2 2026 SECOND with 1 of 3 signatures (threshold 2)", one.outcome, one.tx);

  section("4e", "Cheat: bet once the figure is known");
  const marketA = { id: BigInt(file.data.markets.find((m) => m.name === "A-first-print")!.id) };
  const bettor = keys.keypair("bettor-no");
  const market = marketClient(net, c.market!.id, bettor);
  const late = await refused(
    "bet after the close",
    "bettor-no",
    market.bet({ ...marketA, user: bettor.publicKey(), side: { tag: "No", values: undefined }, amount: 50n * XLM }),
    market.market(marketA),
  );
  step("4e", `Bet 50 XLM on NO in market #${marketA.id}, now that the first print is out`, late.outcome, late.tx);

  section("6", "Settlement after the challenge window");
  await waitUntil(final, `for the ${DEMO_PARAMS.challengeWindow} s challenge window (last proposal ${last.label} ${last.period})`);
  for (const m of file.data.markets.filter((x) => x.name !== "C-challenged" && x !== named)) {
    await settleAndClaim(ctx, m, { waitUntil: Date.now() + 120_000 });
    const answer = JSON.parse(m.settle!.answer) as { values?: [{ values?: [string, string] }] };
    const v = answer.values?.[0]?.values;
    step("6", `Market #${m.id} [${m.name}]`, `${m.settle!.state.includes("Yes") ? "YES" : m.settle!.state.includes("No") ? "NO" : m.settle!.state} on ${v ? `${v[1]} ${pct(BigInt(v[0]))}` : "?"}`, m.settle!.tx);
    for (const cl of m.claims) step("6", `  ${cl.role} claims market #${m.id}`, `${BigInt(cl.amount) / XLM} XLM`, cl.tx);
  }

  section("4f", "Cheat: the admin throws out a figure that is final");
  const out = await refused("throw out Q3 2026 ADV", "admin", oracle.resolve_dispute({ ...q3, label: "ADV", keep: false }), oracle.period(q3));
  step("4f", "The admin tries to void the first print of Q3 2026", out.outcome, out.tx);

  section("6b", "The two notes pay their coupons, and the swap pays the difference between them");
  for (const spec of noteSpecs) {
    const n = await payNote({ net, keys, file, note: file.data.notes!.find((x) => x.name === spec.name)!, policy: spec.policy, log });
    const p = n.pay!;
    step("6b", `Note on ${n.policy} pays its holder`, `${bpsPct(p.coupon_bps)} on ${p.answer.label} ${pct(BigInt(p.answer.value))}: ${BigInt(p.amount) / XLM} XLM`, p.tx);
  }
  const s = (await settleSwap({ net, keys, file, swap, ...revision, log })).settle!;
  const [onFirst, onSecond] = file.data.notes!.map((n) => BigInt(n.pay!.amount));
  const both = onFirst! + BigInt(s.amount);
  step(
    "6b",
    `Swap pays the first note's holder the revision, ${pct(BigInt(s.from.value))} to ${pct(BigInt(s.to.value))}`,
    `${BigInt(s.amount) / XLM} XLM; with that coupon ${both / XLM} XLM${both === onSecond ? ", the same as the second note paid" : ""}`,
    s.tx,
  );

  section("6c", "The market another author wrote settles on the same two estimates, through the feed");
  await waitUntil(Math.max(...hedge.markets.map((m) => m.resolves_from)), "for its markets to be resolvable");
  await settleHedge({ net, keys, file, log });
  for (const m of hedge.markets) {
    const side = { ResolvedYes: "YES", ResolvedNo: "NO" }[m.resolve!.status] ?? m.resolve!.status;
    step("6c", `Stellar Hedge market #${m.id} on ${m.asset}`, `${side} at ${pct(BigInt(m.resolve!.price) / FEED_TENTH)}`, m.resolve!.tx);
    for (const cl of m.claims) step("6c", `  ${cl.role} claims it`, `${BigInt(cl.amount) / XLM} XLM`, cl.tx);
  }
  const disputed = await read("lastprice", feedClient(net, feed.id).lastprice({ asset: { tag: "Other", values: ["20262_ADV"] } }));
  if (disputed) throw new Error(`the feed has a price for a disputed estimate: ${disputed.price}`);
  step("6c", "The feed's price for the disputed Q2 2026 advance estimate", "none: no contract can settle on it through the feed");

  section("7", "Bonus: one question, three government-anchored versions");
  for (const label of ["ADV", "SECOND", "THIRD"]) {
    const r = await read("resolve", oracle.resolve({ series: GDP, period: 20261, policy: { tag: "Label", values: [label] } }));
    const out = r.tag === "Ready" ? `${pct(r.values[0])} → ${r.values[0] >= 20n ? "YES" : "NO"}` : r.tag;
    step("7", `"Q1 2026 growth ≥ 2.0%?" on ${label}`, out);
  }

  section("7b", "Attested-only: \"Did June 2025 payrolls grow?\" under each policy");
  const asOf = Date.parse("2025-10-01T00:00:00Z") / 1000;
  const policies = [
    ...["FIRST", "REV1", "REV2", "BENCH"].map((l) => ({ name: `Label(${l})`, policy: { tag: "Label" as const, values: [l] as const } })),
    { name: "FirstPrint", policy: { tag: "FirstPrint" as const, values: undefined } },
    { name: "AsOf(2025-10-01)", policy: { tag: "AsOf" as const, values: [BigInt(asOf)] as const } },
  ];
  for (const { name, policy } of policies) {
    const r = await read("resolve", oracle.resolve({ series: PAYEMS, period: 202506, policy }));
    const out = r.tag === "Ready" ? `${r.values[1]} ${jobs(r.values[0])} → ${r.values[0] > 0n ? "YES" : "NO"}` : r.tag;
    step("7b", `"Did June 2025 payrolls grow?" on ${name}`, out);
  }

  section("4d", "The challenged market refunds everyone");
  const cm = file.data.markets.find((x) => x.name === "C-challenged")!;
  await waitUntil(cm.resolve_by, "for Market C's resolve_by while its value stays disputed");
  await settleAndClaim(ctx, cm, { waitUntil: Date.now() + 120_000 });
  step("4d", `Market #${cm.id} [C-challenged]`, `${cm.settle!.state.includes("Void") ? "VOID" : cm.settle!.state}: nobody is paid on a disputed value`, cm.settle!.tx);
  for (const cl of cm.claims) step("4d", `  ${cl.role} refunded from market #${cm.id}`, `${BigInt(cl.amount) / XLM} XLM`, cl.tx);
  const { record: rd } = await send(net, "resolve dispute", oracle.resolve_dispute({ series: GDP, period: 20262, label: "ADV", keep: false }));
  file.data.vintages.find((v) => v.series === GDP && v.period === 20262 && v.label === "ADV")!.voided_tx = rd.hash;
  file.record(rd);
  step("4d", "Admin resolves the dispute (keep = false)", "record voided, challenger's bond refunded", rd);

  section("8", "fp verify against this demo oracle");
  const readPeriod = async (series: string, period: number): Promise<OracleRecordView[]> => {
    const s = await read("period", oracleClient(net, oracleId).period({ series, period }));
    return s.vintages.map(recordView);
  };
  for (const v of file.data.vintages.filter((x) => x.period === 20263)) {
    const r = await verifyPosting(v.commerce_tx!, { root, horizon, readPeriod, oracleName: `${net.name} demo oracle` });
    console.log(renderResult(r).replace(/^/gm, "    "));
    step("8", `fp verify ${v.commerce_tx!.slice(0, 10)}… (${v.label})`, r.ok ? "verified" : "NOT verified");
    if (!r.ok) process.exitCode = 1;
  }

  section("9", "Summary");
  const w = Math.max(...steps.map((s) => s.what.length));
  for (const s of steps) console.log(`  ${s.step.padEnd(3)} ${s.what.padEnd(w)}  ${s.outcome}${s.explorer ? `  ${s.explorer}` : s.tx ? `  ${s.tx}` : ""}`);
  console.log(`\n  Every transaction is in ${path.replace(root + "/", "")}. Oracle: ${net.explorerContract(oracleId) ?? oracleId}`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? (e.stack ?? e.message) : e);
  process.exit(1);
});
