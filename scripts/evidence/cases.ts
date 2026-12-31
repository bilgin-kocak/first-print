/** The rules and the cases outside prediction markets: bonds, swaps, storms and pensions. */
import { isoSeconds } from "@first-print/core";
import { toIndexCorrection } from "../index-correction";
import { curl, document, json, writeFixture as write } from "../sources";
import { toStellarAid } from "../stellar-aid";
import { toQuickBond, toStormBond } from "../storm-bond";
import { toSwapIndices } from "../swap-indices";
import { type TreasurySources, toTreasuryRule } from "../treasury-rule";

const FISCAL_DATA = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1";
const TIPS = { code: "TIPS", issuer: "GAJ4KSYLVBJKQ4UBPKJJXPYWVIRZWVTIYRMHBXTHGCDS4XJXXYEUALVD" };

/** Which version US inflation-protected bonds and inflation swaps pay on. */
export async function rules(): Promise<void> {
  const cfr =
    "https://www.govinfo.gov/content/pkg/CFR-2025-title31-vol2/xml/CFR-2025-title31-vol2-part356-appB.xml";
  const notice =
    "https://www.treasurydirect.gov/instit/annceresult/press/preanre/2025/SPL_20251126_1.pdf";
  const used = `${FISCAL_DATA}/accounting/od/tips_cpi_data_detail?fields=index_date,ref_cpi&filter=index_date:eq:2026-01-01&page%5Bsize%5D=1`;
  const outstanding = `${FISCAL_DATA}/debt/mspd/mspd_table_1?fields=record_date,security_class_desc,total_mil_amt&sort=-record_date&page%5Bsize%5D=20`;
  const asset = `https://horizon.stellar.org/assets?asset_code=${TIPS.code}&asset_issuer=${TIPS.issuer}`;
  const swaps = {
    list: "https://www.fpml.org/coding-scheme/inflation-index-description",
    note: "https://www.isda.org/a/RARgE/CPI-U_Fixing_Market_Practice_Notice_25-11-2025.pdf",
  };
  const { records } = json<{ _embedded: { records: TreasurySources["asset"]["records"] } }>(
    asset,
  )._embedded;
  const rule = toTreasuryRule(
    {
      regulation: { url: cfr, xml: curl(cfr).toString("utf8") },
      notice: await document(notice),
      used: { url: used, rows: json<{ data: TreasurySources["used"]["rows"] }>(used).data },
      outstanding: {
        url: outstanding,
        rows: json<{ data: TreasurySources["outstanding"]["rows"] }>(outstanding).data,
      },
      asset: { url: asset, records, toml: curl(records[0]!._links.toml.href).toString("utf8") },
    },
    isoSeconds(),
  );
  const indices = toSwapIndices(
    {
      list: { url: swaps.list, xml: curl(swaps.list).toString("utf8") },
      note: await document(swaps.note),
    },
    isoSeconds(),
  );
  write("rules/us-tips.json", rule);
  write("rules/inflation-swaps.json", indices);
  console.log(
    `US Treasury: index number ${rule.notice.index_number} on ${rule.notice.date}, ${rule.outstanding.usd_millions} million USD outstanding`,
  );
  console.log(
    `FpML: ${indices.list.name_a_version} of ${indices.list.indices} inflation indices name a version, ${indices.both.length} exist under both names`,
  );
}

/**
 * Two bonds that paid by a hurricane's pressure, a figure given twice, and the aid that is paid on
 * Stellar.
 */
export async function storm(): Promise<void> {
  const artemis = (path: string) => {
    const url = `https://www.artemis.bm/news/${path}/`;
    return { url, html: curl(url).toString("utf8") };
  };
  const bond = toStormBond(
    {
      after: artemis("multicat-mexico-cat-bond-faces-hurricane-patricia-loss-but-how-much"),
      outcome: artemis("multicat-mexico-2012-class-c-cat-bond-notes-officially-a-50-loss"),
      market: artemis("annual-catastrophe-bond-issuance-record-broken-at-25-9bn"),
      report: await document("https://www.nhc.noaa.gov/data/tcr/EP202015_Patricia.pdf"),
      worldBank: await document(
        "https://documents1.worldbank.org/curated/en/799241548872273775/insuring-the-philippines-against-natural-disasters-case-study.pdf",
      ),
    },
    isoSeconds(),
  );
  write("cases/mexico-storm-bond-2015.json", bond);
  console.log(`${bond.bond}: ${bond.usd_millions_paid} of ${bond.usd_millions} million USD paid`);
  const quick = toQuickBond(
    await document(
      "https://thedocs.worldbank.org/en/doc/401877c87631461af8ad227793affc5f-0340012025/original/Case-Study-Jamaica-2024-Cat-Bond.pdf",
    ),
    isoSeconds(),
  );
  write("cases/jamaica-storm-bond-2025.json", quick);
  console.log(`Jamaica: ${quick.usd_millions} million USD, ${quick.days} days after the landfall`);
  const aid = toStellarAid(
    await document(
      "https://www.calpnetwork.org/wp-content/uploads/2026/09/Stablecoins-in-humanitarian-cash-transfers-finalF.pdf",
    ),
    isoSeconds(),
  );
  write("cases/aid-on-stellar.json", aid);
  console.log(`UNHCR: ${aid.usd_millions} million USD to ${aid.households} households on Stellar`);
}

/**
 * The error the US found in its consumer price index in 2000: its bonds kept to the first figures,
 * its pensions were made up.
 */
export async function correction(): Promise<void> {
  const page = (url: string) => ({ url, html: curl(url).toString("utf8") });
  const found = toIndexCorrection(
    {
      statement: page("https://treasurydirect.gov/news/2000/release-09-28"),
      law: page("https://www.govinfo.gov/content/pkg/PLAW-106publ554/html/PLAW-106publ554.htm"),
      // Report 94-803 of the Congressional Research Service, from an archive of its reports.
      report: page(
        "https://www.everycrsreport.com/files/2025-01-15_94-803_815e11bcbf9cbed6dd566260223f0cac6ff8120c.html",
      ),
      bulletin: await document(
        "https://trumpwhitehouse.archives.gov/sites/whitehouse.gov/files/omb/bulletins/2001-2008/b01-04.pdf",
      ),
    },
    isoSeconds(),
  );
  write("cases/us-cpi-error-2000.json", found);
  const { increase } = found.pensions;
  console.log(
    `${found.index.name} ${found.index.month}: ${found.index.published}, corrected ${found.index.correct}; pensions ${increase.paid}, corrected ${increase.corrected}`,
  );
}
