/**
 * What fixtures/rules/us-tips.json holds: the rule by which the US Treasury
 * pays its inflation-protected securities when the CPI is revised or missing,
 * quoted from the regulation, and the notice of the one month it needed the
 * second part. Refuses the documents if a sentence isn't there word for word.
 */
import { sentence } from "./market-evidence";

export interface TreasuryRule {
  retrieved_at: string;
  regulation: {
    citation: string;
    source_url: string;
    revised: string;
    missing: string;
    kept: string;
  };
  notice: {
    source_url: string;
    sha256: string;
    date: string;
    index_number: string;
    index: string;
    kept: string;
  };
  /**
   * The reference index the Treasury published for the first day that rests on the missing month.
   */
  used: { source_url: string; index_date: string; ref_cpi: string };
  outstanding: { source_url: string; record_date: string; usd_millions: string };
  /** A fund of these securities whose shares are a token on Stellar mainnet. */
  on_stellar: {
    source_url: string;
    toml_url: string;
    asset_code: string;
    asset_issuer: string;
    name: string;
    accounts: number;
  };
}

export interface TreasurySources {
  regulation: { url: string; xml: string };
  notice: { url: string; sha256: string; text: string };
  used: { url: string; rows: Array<{ index_date: string; ref_cpi: string }> };
  outstanding: {
    url: string;
    rows: Array<{ record_date: string; security_class_desc: string; total_mil_amt: string }>;
  };
  asset: {
    url: string;
    records: Array<{
      asset_code: string;
      asset_issuer: string;
      accounts: { authorized: number };
      _links: { toml: { href: string } };
    }>;
    toml: string;
  };
}

const CLASS = "Treasury Inflation-Protected Securities";

/** The name a stellar.toml gives one asset. */
export function assetName(toml: string, code: string, issuer: string): string {
  const field = (block: string, key: string) =>
    new RegExp(`^${key}\\s*=\\s*"([^"]*)"`, "m").exec(block)?.[1];
  const block = toml
    .split("[[CURRENCIES]]")
    .find((b) => field(b, "code") === code && field(b, "issuer") === issuer);
  const name = block && field(block, "name");
  if (!name) throw new Error(`the stellar.toml doesn't describe ${code}`);
  return name;
}

export function toTreasuryRule(s: TreasurySources, retrievedAt: string): TreasuryRule {
  const cfr = s.regulation.xml.replace(/<[^>]+>/g, "");
  const index = sentence(s.notice.text, "Based on the calculations described in the UOC,");
  const number = /is (\d+\.\d{3})\.$/.exec(index)?.[1];
  const date =
    /FOR IMMEDIATE RELEASE: CONTACT: Treasury Auctions ([A-Z][a-z]+ \d{1,2}, \d{4})/.exec(
      s.notice.text.replace(/\s+/g, " "),
    )?.[1];
  if (!number || !date)
    throw new Error("the Treasury's notice doesn't give its index number and date");
  const [used] = s.used.rows;
  if (!used || Number(used.ref_cpi) !== Number(number))
    throw new Error(`the Treasury's reference index is ${used?.ref_cpi}, not ${number}`);
  const total = s.outstanding.rows.find((r) => r.security_class_desc === CLASS);
  if (!total || !/^\d+(\.\d+)?$/.test(total.total_mil_amt))
    throw new Error(`no total for ${CLASS}`);
  const [asset, ...more] = s.asset.records;
  if (!asset || more.length > 0) throw new Error("expected one asset record");
  return {
    retrieved_at: retrievedAt,
    regulation: {
      citation: "31 CFR Part 356, Appendix B, Section I, Paragraph B.4",
      source_url: s.regulation.url,
      revised: sentence(cfr, "If a previously reported CPI is revised,"),
      missing: sentence(cfr, "If the CPI for a particular month is not reported by"),
      kept: sentence(cfr, "We will not replace it with the actual CPI"),
    },
    notice: {
      source_url: s.notice.url,
      sha256: s.notice.sha256,
      date: new Date(`${date} UTC`).toISOString().slice(0, 10),
      index_number: number,
      index,
      kept: sentence(s.notice.text, "For the purposes of such calculations,"),
    },
    used: { source_url: s.used.url, index_date: used.index_date, ref_cpi: used.ref_cpi },
    outstanding: {
      source_url: s.outstanding.url,
      record_date: total.record_date,
      usd_millions: total.total_mil_amt,
    },
    on_stellar: {
      source_url: s.asset.url,
      toml_url: asset._links.toml.href,
      asset_code: asset.asset_code,
      asset_issuer: asset.asset_issuer,
      name: assetName(s.asset.toml, asset.asset_code, asset.asset_issuer),
      accounts: asset.accounts.authorized,
    },
  };
}
