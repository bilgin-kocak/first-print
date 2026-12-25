/**
 * Policy resolution mirror of `fp_types::resolve_policy` (SPEC §5.1 table,
 * PLAN C3/C6/C8). `fixtures/vectors/policy.json` pins the two together.
 */

export type Status = "Proposed" | "Final" | "Disputed" | "Voided";

export interface PolicyVintage {
  label: string;
  value: bigint;
  releasedAt: bigint;
  finalizesAt: bigint;
  /** Stored status. */
  status: Status;
}

export interface PeriodView {
  /** The series' labels in release order. */
  labels: readonly string[];
  skipped: readonly string[];
  /** Every record in proposal order, voided ones included. */
  vintages: readonly PolicyVintage[];
}

export type Policy =
  { kind: "FirstPrint" } | { kind: "Label"; label: string } | { kind: "AsOf"; t: bigint };

export type Resolution =
  | { kind: "Ready"; value: bigint; label: string; releasedAt: bigint }
  | { kind: "Pending" }
  | { kind: "Unavailable" };

const U64_MAX = (1n << 64n) - 1n;
const PENDING: Resolution = { kind: "Pending" };
const UNAVAILABLE: Resolution = { kind: "Unavailable" };

/** A `Proposed` record becomes `Final` once `now >= finalizesAt`. */
export function effectiveStatus(v: PolicyVintage, now: bigint): Status {
  return v.status === "Proposed" && now >= v.finalizesAt ? "Final" : v.status;
}

/** The non-voided record for `label`, if any (at most one exists). */
function liveVintage(view: PeriodView, label: string): PolicyVintage | undefined {
  return view.vintages.find((v) => v.status !== "Voided" && v.label === label);
}

function ready(v: PolicyVintage): Resolution {
  return { kind: "Ready", value: v.value, label: v.label, releasedAt: v.releasedAt };
}

function resolveLabel(view: PeriodView, label: string, now: bigint): Resolution {
  if (view.skipped.includes(label)) return UNAVAILABLE;
  const v = liveVintage(view, label);
  return v && effectiveStatus(v, now) === "Final" ? ready(v) : PENDING;
}

export function resolvePolicy(
  view: PeriodView,
  policy: Policy,
  now: bigint,
  asOfGrace: bigint,
): Resolution {
  switch (policy.kind) {
    case "Label":
      return resolveLabel(view, policy.label, now);
    case "FirstPrint": {
      const first = view.labels.find((l) => !view.skipped.includes(l));
      return first === undefined ? UNAVAILABLE : resolveLabel(view, first, now);
    }
    case "AsOf": {
      const sum = policy.t + asOfGrace;
      if (now < (sum > U64_MAX ? U64_MAX : sum)) return PENDING;
      let latest: PolicyVintage | undefined;
      for (const v of view.vintages) {
        if (v.status === "Voided" || v.releasedAt > policy.t) continue;
        if (effectiveStatus(v, now) !== "Final") return PENDING;
        if (!latest || v.releasedAt > latest.releasedAt) latest = v;
      }
      if (latest) return ready(latest);
      return view.labels.every((l) => view.skipped.includes(l)) ? UNAVAILABLE : PENDING;
    }
  }
}
