/**
 * Storm aid in two halves, for two real hurricanes: one on the first bulletin, one on the final
 * report. Attested-only, because the hurricane center posts no hash of either.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deployAid, openAid, payAid } from "@first-print/chain";
import { proposeLandfall } from "@first-print/watcher";
import { EACH, FAMILIES, LINE, stormAid } from "../storm-aid";
import { loadStormIndex, stormName } from "../storm-fixtures";
import { inSeconds, named, section, step, untilFinal, xlm, type Demo } from "./context";

/** The documents of one kind, one for each storm. */
const storms = (d: Demo, label: string) =>
  loadStormIndex(d.root).entries.filter((e) => e.label === label);

/** The fund pays in before the figures are out. */
export async function openStormAid(d: Demo): Promise<void> {
  section(d, "Storm aid: a fund pays in for families, half on each of the storm's two figures");
  await deployAid({ ...d, wasm: d.wasm.aid });
  for (const storm of storms(d, "UPDATE")) {
    const aid = await openAid({
      ...d,
      spec: stormAid(storm, await inSeconds(d, 3600)),
    });
    step(
      d,
      `Aid for ${stormName(storm)}: ${FAMILIES.length} families get ${xlm(EACH)} each at ${LINE} mb or lower in the first bulletin, and ${xlm(EACH)} more at ${LINE} mb or lower in the final report`,
      `open; ${xlm(2n * EACH * BigInt(FAMILIES.length))} paid in by the fund`,
      aid.open_tx,
    );
  }
}

/** Proposes one of each storm's two documents. */
async function propose(d: Demo, label: string): Promise<void> {
  for (const storm of storms(d, label)) {
    const bytes = readFileSync(join(d.root, "fixtures/storms", storm.file));
    const outcome = await proposeLandfall(d, bytes, storm.url);
    if (outcome.status !== "proposed")
      throw new Error(`the figure in ${storm.file} was already proposed`);
    step(
      d,
      `${stormName(storm)}, ${label === "UPDATE" ? "bulletin" : "final report"} of ${storm.released_at.slice(0, 10)}: ${storm.value} mb (attested-only)`,
      "proposed",
      outcome.record,
    );
  }
}

export async function firstBulletins(d: Demo): Promise<void> {
  section(d, "The storms' first bulletins");
  await propose(d, "UPDATE");
}

export async function finalReports(d: Demo): Promise<void> {
  section(d, "The storms' final reports, months later");
  await propose(d, "REPORT");
}

/** Pays what the storms' figures of this kind decide: one half of each storm's aid. */
async function pay(d: Demo, label: string, half: 0 | 1): Promise<void> {
  const figures = storms(d, label);
  await untilFinal(d, figures.at(-1)!);
  for (const storm of figures) {
    const aid = named(d.file.require("aids"), storm.name.toLowerCase());
    const { decided } = (await payAid({ ...d, aid })).parts[half]!;
    if (!decided) throw new Error(`the aid for ${stormName(storm)} still waits for ${label}`);
    step(
      d,
      `${stormName(storm)}, ${storm.value} mb`,
      decided.outcome === "Paid"
        ? `${FAMILIES.length} families get ${xlm(EACH)} each`
        : `${xlm(EACH * BigInt(FAMILIES.length))} goes back to the fund`,
      decided.tx,
    );
  }
}

export async function payFirstHalf(d: Demo): Promise<void> {
  section(d, "The first half is paid, long before the final report");
  await pay(d, "UPDATE", 0);
}

export async function paySecondHalf(d: Demo): Promise<void> {
  section(d, "The final reports decide the second half, and nobody has to pay anything back");
  await pay(d, "REPORT", 1);
}
