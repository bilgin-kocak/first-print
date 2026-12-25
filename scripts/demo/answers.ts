/**
 * Chapters 7 to 9: what the oracle answers under each policy, the independent check, and the list
 * of all steps.
 */
import type { Policy } from "@first-print/bindings/oracle";
import { recordView, renderResult, verifyPosting } from "@first-print/cli";
import { oracleClient, read } from "@first-print/chain";
import { unixSeconds } from "@first-print/core";
import { FIRST_PRINT, GDP, PAYEMS, estimate, jobs, pct, section, step, type Demo } from "./context";

interface Question {
  text: string;
  series: string;
  period: number;
  yes: (value: bigint) => boolean;
  show: (value: bigint, label: string) => string;
}

/** Asks the oracle the same question under each policy. */
async function ask(
  d: Demo,
  n: string,
  q: Question,
  policies: Record<string, Policy>,
): Promise<void> {
  const oracle = oracleClient(d.net, d.file.contract("oracle").id);
  for (const [name, policy] of Object.entries(policies)) {
    const r = await read("resolve", oracle.resolve({ series: q.series, period: q.period, policy }));
    const answer =
      r.tag === "Ready"
        ? `${q.show(r.values[0], r.values[1])} → ${q.yes(r.values[0]) ? "YES" : "NO"}`
        : r.tag;
    step(d, n, `"${q.text}" on ${name}`, answer);
  }
}

export async function askAboutGrowth(d: Demo): Promise<void> {
  section("7", "Bonus: one question, three government-anchored versions");
  const question = {
    text: "Q1 2026 growth ≥ 2.0%?",
    series: GDP,
    period: 20261,
    yes: (v: bigint) => v >= 20n,
    show: pct,
  };
  await ask(d, "7", question, {
    ADV: estimate("ADV"),
    SECOND: estimate("SECOND"),
    THIRD: estimate("THIRD"),
  });
}

export async function askAboutJobs(d: Demo): Promise<void> {
  section("7b", 'Attested-only: "Did June 2025 payrolls grow?" under each policy');
  const show = (v: bigint, label: string) => `${label} ${jobs(v)}`;
  const question = {
    text: "Did June 2025 payrolls grow?",
    series: PAYEMS,
    period: 202506,
    yes: (v: bigint) => v > 0n,
    show,
  };
  await ask(d, "7b", question, {
    ...Object.fromEntries(
      ["FIRST", "REV1", "REV2", "BENCH"].map((label) => [`Label(${label})`, estimate(label)]),
    ),
    FirstPrint: FIRST_PRINT,
    "AsOf(2025-10-01)": { tag: "AsOf", values: [BigInt(unixSeconds("2025-10-01T00:00:00Z"))] },
  });
}

export async function verify(d: Demo): Promise<void> {
  section("8", "fp verify against this demo oracle");
  const oracle = oracleClient(d.net, d.file.contract("oracle").id);
  const readPeriod = async (series: string, period: number) =>
    (await read("period", oracle.period({ series, period }))).vintages.map(recordView);
  for (const v of d.file.data.vintages.filter((x) => x.period === 20263)) {
    const r = await verifyPosting(v.commerce_tx!, {
      root: d.root,
      horizon: d.horizon,
      readPeriod,
      oracleName: `${d.net.name} demo oracle`,
    });
    console.log(renderResult(r).replace(/^/gm, "    "));
    step(
      d,
      "8",
      `fp verify ${v.commerce_tx!.slice(0, 10)}… (${v.label})`,
      r.ok ? "verified" : "NOT verified",
    );
    if (!r.ok) process.exitCode = 1;
  }
}

export function summary(d: Demo): void {
  section("9", "Summary");
  const steps = d.file.require("demo_steps");
  const width = Math.max(...steps.map((s) => s.what.length));
  for (const s of steps) {
    const link = s.explorer ?? s.tx;
    console.log(
      `  ${s.step.padEnd(3)} ${s.what.padEnd(width)}  ${s.outcome}${link ? `  ${link}` : ""}`,
    );
  }
  const { id } = d.file.contract("oracle");
  console.log(
    `\n  Every transaction is in ${d.file.path.replace(`${d.root}/`, "")}. Oracle: ${d.net.explorerContract(id) ?? id}`,
  );
}
