import { describe, expect, it } from "vitest";
import { toStellarAid } from "./stellar-aid";

const start =
  "In December 2022, UNHCR launched a blockchain-based cash assistance program in Ukraine using the Stellar Aid Assist platform.";
const token =
  "Recipients receive USDC (USD-pegged stablecoin) directly into Vesseo self-custodial wallets on their smartphones.";
const paid = "By year two, UNHCR had disbursed USD 4.6 million to 2,500 households.";
const paper = (...sentences: string[]) => ({
  url: "paper",
  sha256: "ab",
  text: `Case study ${sentences.join(" ").replace("self-", "self- ")} Key insight`,
});

describe("toStellarAid", () => {
  it("reads what the refugee agency has paid in USDC on Stellar", () => {
    expect(toStellarAid(paper(start, token, paid), "2026-12-31T00:00:00Z")).toEqual({
      retrieved_at: "2026-12-31T00:00:00Z",
      usd_millions: 4.6,
      households: 2500,
      since: 2022,
      country: "Ukraine",
      quotes: {
        start: { source_url: "paper", sha256: "ab", quote: start },
        token: { source_url: "paper", sha256: "ab", quote: token },
        paid: { source_url: "paper", sha256: "ab", quote: paid },
      },
    });
  });

  it.each([
    ["another network", paper(start.replace("the Stellar Aid Assist", "another"), token, paid)],
    ["another currency", paper(start, token, paid.replace("USD", "EUR"))],
    ["no households", paper(start, token, paid.replace("households", "people"))],
  ])("refuses a paper with %s", (_, changed) => {
    expect(() => toStellarAid(changed, "")).toThrow(/doesn't read as expected/);
  });

  it("refuses a paper without the payments", () => {
    expect(() => toStellarAid(paper(start, token), "")).toThrow(/one sentence/);
  });
});
