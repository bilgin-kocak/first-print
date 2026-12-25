/**
 * What fixtures/rules/inflation-swaps.json holds: the index names FpML lists
 * for inflation swaps, most of which say whether the contract follows the
 * figure first published or the revised one, and what ISDA wrote about the
 * month that never got a figure. Refuses documents that don't read that way.
 */
import { sentence } from "./market-evidence";

export interface SwapIndex {
  code: string;
  name: string;
}

export interface SwapIndices {
  retrieved_at: string;
  list: {
    source_url: string;
    version: string;
    based_on: string;
    indices: number;
    name_a_version: number;
  };
  /** Indices that exist twice, once under each name. */
  both: Array<{ non_revised: SwapIndex; revised: SwapIndex }>;
  missing_month: { source_url: string; sha256: string; date: string; quote: string };
}

export interface SwapSources {
  list: { url: string; xml: string };
  note: { url: string; sha256: string; text: string };
}

const plain = (s: string) =>
  s
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const all = (xml: string, re: RegExp) => [...xml.matchAll(re)].map((m) => m[1]!);
const NON_REVISED = /non-revised/i;

export function toSwapIndices(s: SwapSources, retrievedAt: string): SwapIndices {
  const { xml } = s.list;
  const rows = all(xml, /<Row>([\s\S]*?)<\/Row>/g).map((row): SwapIndex => {
    const [code, , name] = all(row, /<SimpleValue>([\s\S]*?)<\/SimpleValue>/g).map(plain);
    if (!code || !name) throw new Error(`an FpML row without a code or a name: ${plain(row)}`);
    return { code, name: name.replace(/\.$/, "") };
  });
  const version = /<Version>([^<]+)<\/Version>/.exec(xml)?.[1];
  const basedOn = /<doc:paragraph>([\s\S]*?)<\/doc:paragraph>/.exec(xml)?.[1];
  if (!version || !basedOn || rows.length === 0)
    throw new Error("this isn't FpML's list of inflation indices");
  const revisedNames = new Map(
    rows.filter((r) => !NON_REVISED.test(r.name)).map((r) => [r.name.toLowerCase(), r]),
  );
  const both = rows.flatMap((r) => {
    const revised =
      NON_REVISED.test(r.name) &&
      revisedNames.get(r.name.toLowerCase().replace("non-revised", "revised"));
    return revised ? [{ non_revised: r, revised }] : [];
  });
  if (both.length === 0) throw new Error("no index has both a revised and a non-revised name");

  const text = plain(s.note.text);
  const date = /\b([A-Z][a-z]+ \d{1,2}, \d{4}) Market Practice Note\b/.exec(text)?.[1];
  if (!date) throw new Error("ISDA's note has no date");
  return {
    retrieved_at: retrievedAt,
    list: {
      source_url: s.list.url,
      version,
      based_on: plain(basedOn),
      indices: rows.length,
      name_a_version: rows.filter((r) => /\b(non-)?revised\b/i.test(r.name)).length,
    },
    both,
    missing_month: {
      source_url: s.note.url,
      sha256: s.note.sha256,
      date: new Date(`${date} UTC`).toISOString().slice(0, 10),
      quote: sentence(text, "ISDA members have expressed uncertainty"),
    },
  };
}
