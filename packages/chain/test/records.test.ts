import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  isVersion,
  parsePolicy,
  policyText,
  settledAnswer,
  settledOutcome,
  versionName,
  type Deployment,
} from "../src";

const dir = new URL("../../../deployments/", import.meta.url);
const stored = readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .map((f) => JSON.parse(readFileSync(new URL(f, dir), "utf8")) as Deployment);
const settled = (state: string, answer = "") => ({ settle: { state, answer, tx: "t" } });

describe("a version", () => {
  const second = { series: "US_REAL_GDP_SAAR", period: 20263, label: "SECOND" };

  it("is found by its series, period and label", () => {
    expect(isVersion(second)({ ...second })).toBe(true);
    for (const other of [{ series: "US_PCE_PRICES_SAAR" }, { period: 20262 }, { label: "ADV" }])
      expect(isVersion(second)({ ...second, ...other })).toBe(false);
  });

  it("is called by all three", () => {
    expect(versionName(second)).toBe("US_REAL_GDP_SAAR 20263 SECOND");
  });
});

describe("a market's stored settlement", () => {
  it("says how the market came out", () => {
    expect(settledOutcome({})).toBeUndefined();
    expect(settledOutcome(settled('{"tag":"Open"}'))).toBeUndefined();
    expect(settledOutcome(settled('{"tag":"Void"}'))).toBe("VOID");
    expect(settledOutcome(settled('{"tag":"Resolved","values":[{"tag":"Yes"}]}'))).toBe("YES");
    expect(settledOutcome(settled('{"tag":"Resolved","values":[{"tag":"No"}]}'))).toBe("NO");
  });

  it("says what the oracle answered", () => {
    expect(settledAnswer({})).toBeUndefined();
    for (const tag of ["NotAsked", "Failed"])
      expect(settledAnswer(settled("", JSON.stringify({ tag })))).toEqual({ tag });
    expect(
      settledAnswer(settled("", '{"tag":"Answered","values":[{"tag":"Unavailable"}]}')),
    ).toEqual({ tag: "Unavailable" });
    expect(
      settledAnswer(
        settled(
          "",
          '{"tag":"Answered","values":[{"tag":"Ready","values":["34","ADV","1793277000"]}]}',
        ),
      ),
    ).toEqual({
      tag: "Ready",
      value: "34",
      label: "ADV",
    });
  });

  it("is refused when it says something else", () => {
    for (const state of [
      '{"tag":"Resolved"}',
      '{"tag":"Resolved","values":[{"tag":"Maybe"}]}',
      '{"tag":"Paused"}',
      '{"tag":"toString"}',
    ]) {
      expect(() => settledOutcome(settled(state)), state).toThrow("can't read the market state");
    }
    for (const answer of [
      '{"tag":"Ready"}',
      '{"tag":"Answered","values":[{"tag":"Ready","values":["34"]}]}',
      '{"tag":"Answered","values":[{"tag":"Late"}]}',
    ]) {
      expect(() => settledAnswer(settled("", answer)), answer).toThrow(
        "can't read the oracle's answer",
      );
    }
  });
});

describe("a stored policy", () => {
  it.each(["FirstPrint", "Label(SECOND)", "AsOf(1797800000)"])(
    "reads %s and writes it the same way",
    (text) => {
      expect(policyText(parsePolicy(text))).toBe(text);
    },
  );

  it.each([
    "",
    "firstprint",
    "Label()",
    "Label(A)B",
    "xLabel(A)",
    "AsOf(tomorrow)",
    "AsOf(1)2",
    "Latest",
  ])("refuses '%s'", (text) => {
    expect(() => parsePolicy(text)).toThrow("unknown policy");
  });
});

it("reads everything in the committed deployment files", () => {
  const markets = stored.flatMap((d) => d.markets);
  expect(markets.length).toBeGreaterThan(5);
  for (const m of markets) {
    expect(policyText(parsePolicy(m.policy))).toBe(m.policy);
    // A market that settled on a version came out one way or the other, or void because nobody was
    // on the side that won.
    if (m.settle) expect([settledOutcome(m), settledAnswer(m)!.tag]).not.toContain(undefined);
  }
});
