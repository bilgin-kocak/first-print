/**
 * The versions of one figure: what this build's files have of each, and how each one stands on the
 * oracle.
 */
import type { PeriodState, Vintage } from "@first-print/bindings/oracle";
import { isVersion } from "@first-print/chain/records";
import { bytesToHex, type Status } from "@first-print/core";
import type { Tone } from "./components/ui";
import {
  FIRST_POSTING,
  FIXTURES,
  GDP,
  LABOR,
  PAYEMS,
  PAYEMS_PERIOD,
  release,
  type Deployment,
  type FixtureDoc,
  type LaborDoc,
  type VintageRecord,
} from "./data";
import { span } from "./format";
import type { Reading } from "./readings";
import { published } from "./revised-answers";

/** Every record that was proposed for one version, oldest first, voided ones too. */
const recordsIn = (
  d: Deployment | undefined,
  series: string,
  period: number,
  label: string,
): VintageRecord[] => (d?.vintages ?? []).filter(isVersion({ series, period, label }));

/**
 * One estimate of one quarter's growth: BEA's document, with its Commerce posting, and what was
 * recorded.
 */
export interface VersionRow {
  period: number;
  label: string;
  fixture?: FixtureDoc;
  records: VintageRecord[];
}

/** The quarters with a document or a record, newest first. */
export function gdpPeriods(deployment?: Deployment): number[] {
  const periods = new Set<number>();
  for (const f of FIXTURES) {
    if (
      f.extraction.ok &&
      f.extraction.period &&
      f.extraction.label &&
      (GDP.labels as readonly string[]).includes(f.extraction.label)
    ) {
      periods.add(f.extraction.period);
    }
  }
  for (const v of deployment?.vintages ?? []) if (v.series === GDP.id) periods.add(v.period);
  return [...periods].sort((a, b) => b - a);
}

export const versionRows = (period: number, deployment?: Deployment): VersionRow[] =>
  GDP.labels.map((label) => ({
    period,
    label,
    fixture: release(period, label),
    records: recordsIn(deployment, GDP.id, period, label),
  }));

/** One version of a month's jobs figure: its ALFRED vintage and what was recorded. */
export interface PayrollRow {
  label: string;
  doc?: LaborDoc;
  records: VintageRecord[];
}

export const payrollRows = (deployment?: Deployment, period = PAYEMS_PERIOD): PayrollRow[] =>
  PAYEMS.labels.map((label) => ({
    label,
    doc: LABOR.find((d) => d.extraction.ok && d.period === period && d.label === label),
    records: recordsIn(deployment, PAYEMS.id, period, label),
  }));

/** The oracle's records of one label, oldest first. */
export type Records = Reading<readonly Vintage[]>;

export const recordsOf = (period: Reading<PeriodState>, label: string): Records =>
  period.state === "ok"
    ? { state: "ok", value: period.value.vintages.filter((v) => v.input.label === label) }
    : period;

const STATUS_TONE: Record<Status, Tone> = {
  Final: "good",
  Proposed: "info",
  Disputed: "warn",
  Voided: "bad",
};
const STATUS_TEXT: Record<Status, string> = {
  // Two estimates of one quarter are both final for the contract.
  Final: "On the oracle for good",
  Proposed: "Proposed",
  Disputed: "Disputed",
  Voided: "Voided after a challenge",
};
const STATUS_NOTE: Partial<Record<Status, string>> = {
  Disputed: "Someone challenged it. Until that is decided, it settles nothing.",
  Voided: "The oracle holds no value for this version now.",
};

/** When the first of these versions can no longer be challenged. The oracle's answer changes then. */
export function nextFinal({ vintages }: PeriodState): bigint | undefined {
  const open = vintages.filter((v) => v.status.tag === "Proposed").map((v) => v.finalizes_at);
  return open.reduce<bigint | undefined>((a, b) => (a !== undefined && a < b ? a : b), undefined);
}

/** How one version stands, and how to say it. */
interface Standing {
  /** The oracle's record, unless every one was thrown out. */
  live?: Vintage;
  voided: readonly Vintage[];
  /** The oracle had a value for it and has none any more. */
  thrownOut: boolean;
  /** The figure to show: the oracle's, or else the one in this build's files. */
  value?: string | bigint;
  text: string;
  tone: Tone;
  note?: string;
}

/** What the oracle says about one version if it was read, else what the files show. */
export function standing(o: {
  chain?: Records;
  /** The last record of it in the deployment file. */
  record?: VintageRecord;
  /** Its document, if this build has it. */
  doc?: { extraction: { value?: string } };
  /** It came out before Commerce posted hashes. */
  early?: boolean;
  deployment?: Deployment;
  now: bigint;
}): Standing {
  const records = o.chain?.state === "ok" ? o.chain.value : [];
  const live = records.filter((v) => v.status.tag !== "Voided").at(-1);
  const voided = records.filter((v) => v.status.tag === "Voided");
  const thrownOut = !live && voided.length > 0;
  const value =
    live?.input.value ?? (thrownOut ? undefined : o.record?.value) ?? o.doc?.extraction.value;
  const say = (text: string, tone: Tone = "neutral", note?: string): Standing => ({
    live,
    voided,
    thrownOut,
    value,
    text,
    tone,
    note,
  });
  const stored = live ?? voided.at(-1);
  if (stored) {
    // As the contract gives it. The visitor's clock only counts down.
    const s = stored.status.tag;
    const left = Number(stored.finalizes_at - o.now);
    const open =
      left > 0 ? `Open to challenge for another ${span(left)}.` : "Final any moment now.";
    return say(STATUS_TEXT[s], STATUS_TONE[s], s === "Proposed" ? open : STATUS_NOTE[s]);
  }
  if (o.chain?.state === "loading") return say("Reading the oracle");
  if (o.chain?.state === "failed")
    return say(o.record ? "Recorded, oracle unreachable" : "Oracle unreachable", "warn");
  if (o.doc || o.record)
    return say(o.deployment ? "Not on this oracle" : "No oracle in this build");
  if (o.early) return say("No Commerce hash");
  return say(
    "No Commerce hash yet",
    "neutral",
    "No Commerce posting has been matched to this estimate, so the oracle holds no value for it.",
  );
}

/**
 * What there is to say about one estimate of growth. The oracle can have one that came after this
 * build. Then all that the page knows about it is what the oracle stores.
 */
export function versionFacts(
  row: VersionRow,
  at: { deployment?: Deployment; chain?: Records; now: bigint },
) {
  const { fixture } = row;
  const record = row.records.at(-1);
  /** BEA's figure, if it is out and this build has neither its document nor a record of it. */
  const out = fixture || record ? undefined : published(row.period, row.label);
  const early = out !== undefined && out.on < FIRST_POSTING;
  const status = standing({ ...at, record, doc: fixture, early });
  const { live, thrownOut } = status;
  const stored = live?.input;
  /** The posting that the oracle stored with the value. */
  const anchor = stored?.anchor.tier.tag === "GovAnchored" ? stored.anchor : undefined;
  const docHash =
    fixture?.sha256 ?? record?.doc_sha256 ?? (stored && bytesToHex(stored.doc_sha256));
  /** The transaction of Commerce's posting. */
  const postingTx =
    fixture?.posting?.tx_hash ?? record?.commerce_tx ?? (anchor && bytesToHex(anchor.tx_hash));
  const read = at.chain === undefined || at.chain.state === "ok";
  return {
    status,
    /**
     * The value for a contract that names this estimate, once it is final. Until the oracle has
     * been read, it is the one that this build has a record of.
     */
    answer: live
      ? live.status.tag === "Final"
        ? live.input.value
        : undefined
      : record && at.chain?.state !== "ok"
        ? BigInt(record.value)
        : undefined,
    record,
    out,
    early,
    /** Nothing on the oracle but BEA's figure is out, and that sentence says it all. */
    awaited: out !== undefined && !live && !thrownOut && read,
    known: Boolean(fixture || record || live),
    releasedAt: fixture?.extraction.released_at ?? record?.released_at ?? stored?.released_at,
    docHash,
    postingTx,
    anchor,
    /**
     * The memo Commerce posted. For an estimate that came after this build, the oracle's anchor
     * vouches for it.
     */
    memo: fixture ? fixture.posting?.memo_hex : anchor && docHash,
    postedAt: fixture?.posting?.posted_at ?? anchor?.posted_at,
    /** The oracle stored another posting than the one this build knows. */
    otherAnchor:
      anchor && bytesToHex(anchor.tx_hash) !== postingTx ? bytesToHex(anchor.tx_hash) : undefined,
  };
}
