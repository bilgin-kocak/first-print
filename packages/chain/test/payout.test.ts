import { readFileSync } from "node:fs";
import type { State } from "@first-print/bindings/market";
import { describe, expect, it } from "vitest";
import { buyerGets, payout, writerGets, type CoverOutcome, type Deployment } from "../src";

const demo = JSON.parse(
  readFileSync(new URL("../../../deployments/testnet.json", import.meta.url), "utf8"),
) as Deployment;
const claims = demo.markets.flatMap((m) =>
  m.claims.map((c) => ({ m, c, name: `#${m.id} ${c.role}` })),
);

describe("what a market pays", () => {
  it.each(claims)("is what the contract paid in the demo's market $name", ({ m, c }) => {
    const pool = (side: "Yes" | "No", role?: string) =>
      m.bets
        .filter((b) => b.side === side && (!role || b.role === role))
        .reduce((n, b) => n + BigInt(b.amount), 0n);
    const market = {
      state: JSON.parse(m.settle!.state) as State,
      yes_pool: pool("Yes"),
      no_pool: pool("No"),
    };
    expect(payout(market, { yes: pool("Yes", c.role), no: pool("No", c.role) })).toBe(
      BigInt(c.amount),
    );
  });

  it("is nothing before it settles, or for the losing side", () => {
    const pools = { yes_pool: 3n, no_pool: 7n };
    const yes = {
      state: { tag: "Resolved", values: [{ tag: "Yes", values: undefined }] } as const,
      ...pools,
    };
    expect(
      payout({ state: { tag: "Open", values: undefined }, ...pools }, { yes: 3n, no: 0n }),
    ).toBe(0n);
    expect(payout(yes, { yes: 0n, no: 7n })).toBe(0n);
    expect(payout(yes, { yes: 2n, no: 7n })).toBe(6n); // 2 × 10 / 3, rounded down
  });
});

describe("what cover pays", () => {
  it("is what the contract paid in the demo", () => {
    const [cover] = demo.covers!;
    const { outcome, sold, premiums } = cover!.settle!;
    const [bought] = cover!.bought;
    const held = { amount: BigInt(bought!.amount), premium: BigInt(bought!.premium) };
    const offer = {
      terms: { limit: BigInt(cover!.limit) },
      sold: BigInt(sold!),
      premiums: BigInt(premiums!),
    };
    const paid = (role: string) => BigInt(cover!.paid.find((p) => p.role === role)!.amount);
    expect(buyerGets(outcome, held)).toBe(paid(bought!.role));
    expect(writerGets(outcome, offer)).toBe(paid(cover!.writer));
  });

  it("is all there is, whatever the outcome", () => {
    const [mine, others] = [
      { amount: 40n, premium: 8n },
      { amount: 60n, premium: 12n },
    ];
    const offer = { terms: { limit: 150n }, sold: 100n, premiums: 20n };
    const pays = (outcome: CoverOutcome) => [
      buyerGets(outcome, mine),
      buyerGets(outcome, others),
      writerGets(outcome, offer),
    ];
    expect(pays("Changed")).toEqual([40n, 60n, 70n]);
    expect(pays("Stood")).toEqual([0n, 0n, 170n]);
    expect(pays("Refund")).toEqual([8n, 12n, 150n]);
  });
});
