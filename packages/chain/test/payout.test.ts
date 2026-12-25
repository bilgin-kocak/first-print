import { readFileSync } from "node:fs";
import type { State } from "@first-print/bindings/market";
import { describe, expect, it } from "vitest";
import { payout, type Deployment } from "../src";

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
