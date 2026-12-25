/**
 * Chapter 4: attempts to cheat. All of them fail, and those that reach a contract stay on the
 * ledger as failed transactions.
 */
import { networkId, sha256Hex, type VintageInput } from "@first-print/core";
import { marketClient, oracleClient } from "@first-print/chain";
import {
  RefusedError,
  attest,
  gdpVintage,
  prepareGdp,
  toContractInput,
} from "@first-print/watcher";
import { GDP, XLM, named, pdf, refused, section, step, type Demo } from "./context";

const Q2 = { series: GDP, period: 20262 };
const Q3 = { series: GDP, period: 20263 };

/** The oracle as its admin calls it. The admin also sends the forged proposals, as anyone may. */
const oracleOfAdmin = (d: Demo) =>
  oracleClient(d.net, d.file.contract("oracle").id, d.keys.keypair("admin"));

/** A version of a figure with the signatures of the first `n` attestors. */
function signedBy(d: Demo, n: number, at: typeof Q3, v: VintageInput) {
  const context = {
    networkId: networkId(d.net.passphrase),
    oracle: d.file.contract("oracle").id,
    ...at,
    attempt: 0,
  };
  const { sigs } = attest(d.keys.attestorSeeds().slice(0, n), context, v);
  return {
    ...at,
    v: toContractInput(v),
    sigs: sigs.map((s) => ({ index: s.index, sig: Buffer.from(s.sig) })),
  };
}

export async function editDocument(d: Demo): Promise<void> {
  section("4a", "Tamper: an edited PDF");
  const real = pdf(d, "gdp3q26-2nd.pdf");
  const edited = real.slice();
  edited[edited.length - 1]! ^= 0x01;
  const answer: unknown = await prepareGdp(edited, d).catch((e: unknown) => e);
  if (!(answer instanceof RefusedError))
    throw answer instanceof Error ? answer : new Error("the edited PDF was accepted");
  const [got, memo] = [edited, real].map((bytes) => `${sha256Hex(bytes).slice(0, 16)}…`);
  step(
    d,
    "4a",
    "Edited copy of gdp3q26-2nd.pdf (one byte)",
    `refused: sha256 ${got} matches no Commerce memo (the Nov 25 memo is ${memo})`,
  );
}

export async function overwriteFigure(d: Demo): Promise<void> {
  section("4b", "Tamper: overwrite the advance estimate");
  const { extraction, docSha256, posting } = await prepareGdp(pdf(d, "gdp3q26-adv.pdf"), d);
  const forged = { ...gdpVintage(extraction, docSha256, posting), value: 41n };
  const oracle = oracleOfAdmin(d);
  const r = await refused(
    d,
    "overwrite Q3 2026 ADV",
    "admin",
    oracle.propose(signedBy(d, 3, Q3, forged)),
    oracle.period(Q3),
  );
  step(d, "4b", "Re-propose Q3 ADV as 4.1%, signed by all three attestors", r.outcome, r.tx);
}

export async function signWithOneKey(d: Demo): Promise<void> {
  section("4c", "Tamper: too few attestor signatures");
  const { extraction, docSha256, posting } = await prepareGdp(pdf(d, "gdp2q26-2nd.pdf"), d);
  const real = gdpVintage(extraction, docSha256, posting);
  const oracle = oracleOfAdmin(d);
  const r = await refused(
    d,
    "propose Q2 2026 SECOND with one signature",
    "admin",
    oracle.propose(signedBy(d, 1, Q2, real)),
    oracle.period(Q2),
  );
  step(d, "4c", "Propose Q2 2026 SECOND with 1 of 3 signatures (threshold 2)", r.outcome, r.tx);
}

export async function betLate(d: Demo): Promise<void> {
  section("4e", "Cheat: bet once the figure is known");
  const id = BigInt(named(d.file.data.markets, "A-first-print").id);
  const bettor = d.keys.keypair("bettor-no");
  const market = marketClient(d.net, d.file.contract("market").id, bettor);
  const bet = market.bet({
    id,
    user: bettor.publicKey(),
    side: { tag: "No", values: undefined },
    amount: 50n * XLM,
  });
  const r = await refused(d, "bet after the close", "bettor-no", bet, market.market({ id }));
  step(
    d,
    "4e",
    `Bet 50 XLM on NO in market #${id}, now that the first print is out`,
    r.outcome,
    r.tx,
  );
}

export async function voidFinalFigure(d: Demo): Promise<void> {
  section("4f", "Cheat: the admin throws out a figure that is final");
  const oracle = oracleOfAdmin(d);
  const r = await refused(
    d,
    "throw out Q3 2026 ADV",
    "admin",
    oracle.resolve_dispute({ ...Q3, label: "ADV", keep: false }),
    oracle.period(Q3),
  );
  step(d, "4f", "The admin tries to void the first print of Q3 2026", r.outcome, r.tx);
}
