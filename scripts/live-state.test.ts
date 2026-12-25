import type { Deployment, MarketRecord } from "@first-print/chain";
import { describe, expect, it } from "vitest";
import {
  AWAITED,
  isRecorded,
  marketClosed,
  openDeadlines,
  watchIsDone,
  watchedMarkets,
} from "./live-state";

const market = (over: Partial<MarketRecord> = {}): MarketRecord =>
  ({
    name: "m",
    resolve_by: 1_798_459_200,
    bets: [
      { role: "bettor-yes", side: "Yes", amount: "1200000000", tx: "a" },
      { role: "bettor-no", side: "No", amount: "800000000", tx: "b" },
    ],
    claims: [],
    ...over,
  }) as MarketRecord;
const claim = (role: string) => ({ role, amount: "1", tx: "c" });
const VOID = { state: '{"tag":"Void"}', answer: '{"tag":"Pending"}', tx: "d" };
const YES = { state: '{"tag":"Resolved","values":[{"tag":"Yes"}]}', answer: "", tx: "d" };
const THIRD = {
  series: "US_REAL_GDP_SAAR",
  period: 20263,
  label: "THIRD",
} as Deployment["vintages"][number];
const deployment = (m: MarketRecord, vintages: Deployment["vintages"] = []) =>
  ({ markets: [m], vintages }) as unknown as Deployment;

const UNTIL = Date.parse("2026-12-29T18:30:00Z");

describe("the live deployment's state", () => {
  it("closes a market once everyone it owes is paid", () => {
    expect(marketClosed(market())).toBe(false);
    expect(marketClosed(market({ settle: { ...YES, state: '{"tag":"Open"}' } }))).toBe(false);
    expect(marketClosed(market({ settle: VOID, claims: [claim("bettor-yes")] }))).toBe(false);
    expect(
      marketClosed(market({ settle: VOID, claims: [claim("bettor-yes"), claim("bettor-no")] })),
    ).toBe(true);
    expect(marketClosed(market({ settle: YES, claims: [claim("bettor-yes")] }))).toBe(true);
  });

  it("counts a GDP release as recorded once the oracle has every figure that it has a series for", () => {
    const prices = { ...THIRD, series: "US_PCE_PRICES_SAAR" };
    const both = (vintages: Deployment["vintages"]) =>
      ({
        ...deployment(market(), vintages),
        series: [{ id: THIRD.series }, { id: prices.series }],
      }) as Deployment;
    expect(isRecorded(deployment(market(), [THIRD]), AWAITED)).toBe(true);
    expect(isRecorded(both([THIRD]), AWAITED)).toBe(false);
    expect(isRecorded(both([THIRD, prices]), AWAITED)).toBe(true);
    expect(isRecorded(both([{ ...THIRD, label: "SECOND" }, prices]), AWAITED)).toBe(false);
    const jobs = { series: "US_PAYEMS_CHG", period: 202612, label: "FIRST" };
    expect(isRecorded(both([jobs as Deployment["vintages"][number]]), jobs)).toBe(true);
  });

  it("lists the deadlines of open contracts only", () => {
    expect(openDeadlines(deployment(market()), UNTIL)).toEqual([
      Date.parse("2026-12-28T12:00:00Z"),
    ]);
    expect(
      openDeadlines(deployment(market({ settle: YES, claims: [claim("bettor-yes")] })), UNTIL),
    ).toEqual([]);
  });

  it("keeps the watch going after a refund, until the record is on chain or the window closes", () => {
    const refunded = market({ settle: VOID, claims: [claim("bettor-yes"), claim("bettor-no")] });
    expect(watchIsDone(deployment(refunded), UNTIL, UNTIL - 1)).toBe(false);
    expect(watchIsDone(deployment(refunded, [THIRD]), UNTIL, UNTIL - 1)).toBe(true);
    expect(watchIsDone(deployment(refunded), UNTIL, UNTIL)).toBe(true);
    expect(watchIsDone(deployment(market(), [THIRD]), UNTIL, UNTIL)).toBe(false);
  });

  it("leaves markets with a deadline after the watch window to the hourly job", () => {
    const next = market({ name: "next", resolve_by: UNTIL / 1000 + 1 });
    const refunded = market({ settle: VOID, claims: [claim("bettor-yes"), claim("bettor-no")] });
    const both = { markets: [refunded, next], vintages: [] } as unknown as Deployment;
    expect(watchedMarkets(both, UNTIL)).toEqual([refunded]);
    expect(openDeadlines(both, UNTIL)).toEqual([]);
    expect(watchIsDone(both, UNTIL, UNTIL)).toBe(true);
  });
});
