import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolvePolicy, type Policy, type PeriodView, type Resolution, type Status } from "../src";

interface PolicyCase {
  name: string;
  labels: string[];
  skipped: string[];
  vintages: Array<{
    label: string;
    value: string;
    released_at: string;
    finalizes_at: string;
    status: Status;
  }>;
  policy: { kind: "FirstPrint" } | { kind: "Label"; label: string } | { kind: "AsOf"; t: string };
  now: string;
  as_of_grace: string;
  expected:
    | { kind: "Ready"; value: string; label: string; released_at: string }
    | { kind: "Pending" }
    | { kind: "Unavailable" };
}

const root = join(__dirname, "../../..");
const file = JSON.parse(readFileSync(join(root, "fixtures/vectors/policy.json"), "utf8")) as {
  cases: PolicyCase[];
};

function toView(c: PolicyCase): PeriodView {
  return {
    labels: c.labels,
    skipped: c.skipped,
    vintages: c.vintages.map((v) => ({
      label: v.label,
      value: BigInt(v.value),
      releasedAt: BigInt(v.released_at),
      finalizesAt: BigInt(v.finalizes_at),
      status: v.status,
    })),
  };
}

function toPolicy(p: PolicyCase["policy"]): Policy {
  return p.kind === "AsOf" ? { kind: "AsOf", t: BigInt(p.t) } : p;
}

function toExpected(e: PolicyCase["expected"]): Resolution {
  return e.kind === "Ready"
    ? { kind: "Ready", value: BigInt(e.value), label: e.label, releasedAt: BigInt(e.released_at) }
    : e;
}

describe("policy mirror matches fp_types::resolve_policy", () => {
  it("covers every outcome", () => {
    const kinds = new Set(file.cases.map((c) => c.expected.kind));
    expect([...kinds].sort()).toEqual(["Pending", "Ready", "Unavailable"]);
    expect(file.cases.length).toBeGreaterThan(400);
  });

  it.each(file.cases.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    const got = resolvePolicy(toView(c), toPolicy(c.policy), BigInt(c.now), BigInt(c.as_of_grace));
    expect(got).toEqual(toExpected(c.expected));
  });
});
