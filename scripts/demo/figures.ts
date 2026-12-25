/**
 * Chapter 5: the official figures come in, each read from its document and checked before it is
 * proposed.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sha256, utf8 } from "@first-print/core";
import { oracleClient, send } from "@first-print/chain";
import { proposeDocument, proposePayems } from "@first-print/watcher";
import { loadLaborIndex } from "../labor-fixtures";
import { GDP, Q3_2025, jobs, named, pdf, section, step, waitUntil, type Demo } from "./context";

/** Proposes the figures in a BEA document. Our fresh oracle can't have them yet. */
async function propose(d: Demo, name: string) {
  const { outcome, extraction, posting } = await proposeDocument(d, pdf(d, name), { name });
  if (outcome.status !== "proposed") throw new Error(`the figure in ${name} was already proposed`);
  return {
    figure: `${extraction.label} = ${extraction.valueText}%`,
    extraction,
    source: `Commerce tx ${posting.tx_hash.slice(0, 10)}…`,
    tx: outcome.record,
  };
}

export async function proposeAndChallenge(d: Demo): Promise<void> {
  await waitUntil(
    d,
    named(d.file.data.markets, "A-first-print").betting_closes_at,
    "for betting on 2026 to close before any of its values is proposed",
  );
  section("5", "Government-anchored values, proposed through the full pipeline");
  const adv = await propose(d, "gdp2q26-adv.pdf");
  step(d, "5", `Q2 2026 ${adv.figure}`, "proposed", adv.tx);

  section("4d", "Tamper: challenge a value inside its window");
  const challenger = d.keys.keypair("challenger");
  const reason = sha256(utf8("demo: the challenger disputes the extraction"));
  const oracle = oracleClient(d.net, d.file.contract("oracle").id, challenger);
  const { record } = await send(
    d.net,
    "challenge Q2 2026 ADV",
    oracle.challenge({
      challenger: challenger.publicKey(),
      series: GDP,
      period: 20262,
      label: "ADV",
      reason,
    }),
  );
  d.file.record(record);
  step(
    d,
    "4d",
    "Q2 2026 ADV challenged with a 10 XLM bond",
    "Disputed: Market C cannot settle on it",
    record,
  );
}

export async function proposeEstimates(d: Demo): Promise<void> {
  for (const name of [
    "gdp3q26-adv.pdf",
    "gdp3q26-2nd.pdf",
    "gdp1q26-adv.pdf",
    "gdp1q26-2nd.pdf",
    "gdp1q26-3rd.pdf",
  ]) {
    const { extraction, figure, source, tx } = await propose(d, name);
    step(d, "5", `${extraction.year}Q${extraction.quarter} ${figure} (${source})`, "proposed", tx);
  }
}

export async function proposeReplacement(d: Demo): Promise<void> {
  section("5b", "Q3 2025: BEA cancelled the advance estimate and published an initial one instead");
  await waitUntil(
    d,
    named(d.file.data.markets, "D-cancelled-estimate").betting_closes_at,
    "for betting on Q3 2025 to close too",
  );
  const oracle = oracleClient(d.net, d.file.contract("oracle").id, d.keys.keypair("admin"));
  const { record } = await send(
    d.net,
    "skip Q3 2025 ADV",
    oracle.skip_label({ ...Q3_2025, label: "ADV" }),
  );
  d.file.record(record);
  step(
    d,
    "5b",
    "The admin marks the Q3 2025 advance estimate as cancelled",
    "skipped: the oracle answers Unavailable for it",
    record,
  );
  const { figure, source, tx } = await propose(d, "gdp3q25-ini.pdf");
  step(d, "5b", `2025Q3 ${figure} (${source})`, "proposed", tx);
}

/**
 * June 2025's jobs figure in its four versions. Attested-only (SPEC §3.4): no government hash
 * exists for them.
 */
export async function proposePayrolls(d: Demo): Promise<void> {
  for (const e of loadLaborIndex(d.root).entries) {
    const csv = readFileSync(join(d.root, "fixtures/labor", e.file), "utf8");
    const { outcome, value } = await proposePayems(d, {
      label: e.label,
      period: e.period,
      csv,
      releasedAt: e.released_at_unix,
      sourceUrl: e.url,
    });
    if (outcome.status !== "proposed")
      throw new Error(`the figure in ${e.file} was already proposed`);
    step(
      d,
      "7b",
      `June 2025 payrolls ${e.label} = ${jobs(value)} (attested-only, ALFRED vintage ${e.vintage})`,
      "proposed",
      outcome.record,
    );
  }
}
