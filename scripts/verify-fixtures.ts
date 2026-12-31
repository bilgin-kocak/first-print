/**
 * pnpm verify:fixtures: checks every committed document again, without a network.
 *  1. Each BEA PDF still has the SHA-256 recorded in fixtures/bea/index.json, and the extractors,
 *     run now, read the expected label, period, growth and PCE prices in it.
 *  2. That SHA-256 is the memo of the Commerce posting for the release
 *     (fixtures/commerce/postings.json). One release was replaced by BEA after its hash was posted:
 *     there the mismatch has to be found.
 *  3. Every official posting belongs to a PDF.
 *  4. The attested-only documents, payrolls in fixtures/labor/, hurricanes in fixtures/storms/ and
 *     temperatures in fixtures/weather/ and paris/, still have their hashes and give their figures.
 *  5. BEA's web page for each release (fixtures/bea-html/) gives the same figures as its PDF.
 * Prints a table and exits with 1 on any unexpected result. The checks are in fixture-checks.ts.
 */
import { repoRoot } from "@first-print/watcher";
import {
  GOV_ANCHORED,
  checkBea,
  checkLabor,
  checkParis,
  checkStorms,
  checkWeather,
  type Row,
} from "./fixture-checks";
import { checkReleasePages } from "./release-pages";

function print(rows: readonly Row[]): void {
  const headers = [
    "",
    "Release",
    "Label",
    "Value",
    "PCE prices",
    "Released (UTC)",
    "Commerce posting (UTC)",
    "SHA-256",
    "Result",
  ];
  const cells = rows.map((r) => {
    const [mark, result] = r.problems.length
      ? ["❌", `FAIL: ${r.problems.join("; ")}`]
      : ["✅", r.finding];
    return [mark, r.release, r.label, r.value, r.prices, r.released, r.posted, r.hash, result];
  });
  const widths = headers.map((h, i) => Math.max(h.length, ...cells.map((c) => [...c[i]!].length)));
  const line = (texts: string[]) =>
    texts.map((c, i) => c + " ".repeat(widths[i]! - [...c].length)).join("  ");
  console.log(line(headers));
  console.log(widths.map((w) => "-".repeat(w)).join("  "));
  for (const c of cells) console.log(line(c));
  console.log();
}

const root = repoRoot();
const bea = await checkBea(root);
const labor = checkLabor(root);
const storms = await checkStorms(root);
const weather = [...checkWeather(root), ...checkParis(root)];
const web = checkReleasePages(root, bea.figures);
const rows = [...bea.rows, ...labor, ...storms, ...weather];

print(rows);
for (const problem of web.problems) console.log(`❌ ${problem}`);
if (web.problems.length === 0) {
  console.log(
    `✅ BEA's web pages for ${web.pages} releases give the same estimate, quarter, figures and release time as the PDFs.\n`,
  );
}
const failed = rows.filter((r) => r.problems.length > 0).length + web.problems.length;
console.log(
  `${bea.pdfs} PDFs, ${bea.postings} official postings (${bea.account}), ` +
    `${rows.filter((r) => r.problems.length === 0 && r.finding === GOV_ANCHORED).length} government-anchored matches, ` +
    `${labor.length} attested-only payroll vintages, ${storms.length} storm documents and ${weather.length} daily temperatures, ` +
    `${failed} unexpected result(s). pdfjs-dist ${bea.pdfjs}.`,
);
if (failed > 0) process.exitCode = 1;
