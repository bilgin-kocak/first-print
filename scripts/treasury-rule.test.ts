import { describe, expect, it } from "vitest";
import { type TreasurySources, assetName, toTreasuryRule } from "./treasury-rule";

const toml = `VERSION="2.0"
[[CURRENCIES]]
code="TIPS"
issuer="GOTHER"
name="Something else"

[[CURRENCIES]]
code="TIPS"
issuer="GFUND"
name="A TIPS fund"
`;
const sources: TreasurySources = {
  regulation: {
    url: "cfr",
    xml: `<P>(i) If a previously reported CPI is revised, we will continue to use the previously reported (unrevised) CPI.</P>
<P>(iv) If the CPI for a particular month is not reported by the last day of the following month, we will announce an index number. We will base our calculations on it.</P>
<P>We <PRTPAGE P="417"/> will not replace it with the actual CPI when it is reported. Next.</P>`,
  },
  notice: {
    url: "notice",
    sha256: "ab",
    text: `FOR IMMEDIATE RELEASE: CONTACT: Treasury Auctions November 26, 2025 202-504-3550 Based on the calculations described in the UOC, the index number for October 2025 is 325.604. For the purposes of such calculations, Treasury will not replace this index number.`,
  },
  used: { url: "used", rows: [{ index_date: "2026-01-01", ref_cpi: "325.60400" }] },
  outstanding: {
    url: "mspd",
    rows: [
      { record_date: "2026-11-30", security_class_desc: "Bills", total_mil_amt: "1" },
      {
        record_date: "2026-11-30",
        security_class_desc: "Treasury Inflation-Protected Securities",
        total_mil_amt: "2190536.25",
      },
      {
        record_date: "2026-10-31",
        security_class_desc: "Treasury Inflation-Protected Securities",
        total_mil_amt: "2157395.9",
      },
    ],
  },
  asset: {
    url: "asset",
    records: [
      {
        asset_code: "TIPS",
        asset_issuer: "GFUND",
        accounts: { authorized: 285 },
        _links: { toml: { href: "toml" } },
      },
    ],
    toml,
  },
};
const rule = (more: Partial<TreasurySources> = {}) =>
  toTreasuryRule({ ...sources, ...more }, "2026-12-24T00:00:00Z");

describe("toTreasuryRule", () => {
  it("quotes the three sentences of the regulation and the notice", () => {
    const r = rule();
    expect(r.regulation.revised).toBe(
      "If a previously reported CPI is revised, we will continue to use the previously reported (unrevised) CPI.",
    );
    expect(r.regulation.missing).toMatch(/^If the CPI .* index number\.$/);
    expect(r.regulation.kept).toBe(
      "We will not replace it with the actual CPI when it is reported.",
    );
    expect(r.notice).toMatchObject({ date: "2025-11-26", index_number: "325.604" });
    expect(r.outstanding).toMatchObject({ record_date: "2026-11-30", usd_millions: "2190536.25" });
    expect(r.on_stellar).toMatchObject({
      name: "A TIPS fund",
      accounts: 285,
      asset_issuer: "GFUND",
    });
  });

  it("refuses documents that don't say it", () => {
    expect(() => rule({ regulation: { url: "cfr", xml: "<P>Nothing.</P>" } })).toThrow(
      /one sentence/,
    );
    expect(() =>
      rule({
        notice: { ...sources.notice, text: sources.notice.text.replace("325.604", "about 326") },
      }),
    ).toThrow(/index number and date/);
    expect(() =>
      rule({ used: { url: "used", rows: [{ index_date: "2026-01-01", ref_cpi: "325.17400" }] } }),
    ).toThrow(/is 325.17400, not 325.604/);
    expect(() => rule({ outstanding: { url: "mspd", rows: [] } })).toThrow(/no total/);
    expect(() => rule({ asset: { ...sources.asset, records: [] } })).toThrow(/one asset record/);
    expect(() => assetName(toml, "USD", "GFUND")).toThrow(/doesn't describe USD/);
  });
});
