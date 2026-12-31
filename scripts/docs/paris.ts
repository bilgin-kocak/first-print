/** Two evenings in Paris with two temperatures each: what was paid on them, there and here. */
import type { AidRecord, Deployment } from "@first-print/chain";
import { SERIES, readParisReports } from "@first-print/core";
import { reportedDegrees, type PaidDay, type ParisEvidence } from "../paris-evidence";
import {
  fetched,
  formatPeriod,
  isoUtc,
  link,
  part,
  policy,
  scaled,
  table,
  thousands,
  writeTx,
  xlm,
} from "./format";
import type { Inputs } from "./inputs";

const PARIS = SERIES.PAR_HIGH_TEMP_C;
/** So many degrees between the two numbers of a day are a lot. */
const FAR = 3;
const FILES = ["fixtures/markets/paris.json", "fixtures/paris/index.json"];
const STORY = "docs/EVIDENCE.md#two-evenings-in-paris";
const WITNESS = "README.md#a-contract-that-doesnt-take-our-word";

/** "220" → "22 °C", "189" → "18.9 °C" */
const celsius = (tenths: string) => `${scaled(tenths, PARIS.scale).replace(/\.0$/, "")} °C`;
const dollars = (usd: number) => `$${thousands(String(usd))}`;
const event = (day: PaidDay) =>
  `https://polymarket.com/event/${new URL(day.url).searchParams.get("slug")}`;

interface Report {
  /** Paris time, "21:30". */
  at: string;
  degrees: number;
  /** As the airport sent it. */
  text: string;
}

/** The day's reports from an hour before the highest one to an hour and a half after it. */
export function aroundTheHigh(csv: string, period: number): Report[] {
  const day = readParisReports(csv, period);
  if (!day.ok) throw new Error(day.reason);
  const reports = day.document.split("\n").map((text, n) => ({
    at: `${String(Math.floor(n / 2)).padStart(2, "0")}:${n % 2 ? "30" : "00"}`,
    degrees: reportedDegrees(text)!,
    text,
  }));
  const high = reports.findIndex((r) => BigInt(r.degrees) * 10n === day.value);
  return reports.slice(high - 2, high + 4);
}

/** Each of the two days with its documents and what Polymarket paid on it. */
function evenings(i: Inputs) {
  return i.paris.polymarket.days.map((paid) => {
    const [reports, record] = PARIS.labels.map((label) => {
      const found = i.parisNumbers.find((e) => e.period === paid.period && e.label === label);
      if (!found) throw new Error(`no document for ${label} of ${paid.period}`);
      return found;
    });
    if (reports!.value !== `${paid.paid}0`)
      throw new Error(`Polymarket paid on ${paid.paid} °C, not on the airport's highest report`);
    const around = aroundTheHigh(i.parisReports[reports!.file]!, paid.period);
    return { paid, reports: reports!, record: record!, around };
  });
}

/** What the bets on those days have paid on testnet. */
function bets(d: Deployment | undefined) {
  return (d?.aids ?? []).filter((bet) => bet.series === PARIS.id);
}

/** Where the money on one number went. */
const went = ({ decided, amount }: AidRecord["parts"][number]): string => {
  if (!decided) return "waits";
  return decided.outcome === "Paid"
    ? `**YES**, paid ${xlm(amount)} XLM`
    : `**NO**, ${xlm(amount)} XLM went back`;
};

/** The README's opening: one evening, and a bet on each day that settled on both of its numbers. */
export function parisBlock(i: Inputs): string {
  const d = i.days;
  const days = evenings(i);
  const settled = bets(d).filter((bet) => bet.parts.every((p) => p.decided));
  const lines = new Set(
    settled.flatMap((bet) => bet.parts.map((p) => `${bet.cmp} ${p.threshold}`)),
  );
  const { paid, record, around } = days.at(-1)!;
  const [, before, high, after] = around;
  const says = (words: string) => i.paris.press.find((p) => p.quote.includes(words));
  const [complaint, stake, profit] = [
    says("a complaint had been filed"),
    says("The trader bet $119"),
    says("the trader netted $21,398 in profit"),
  ];
  if (!d || settled.length !== days.length || lines.size !== 1 || !complaint || !stake || !profit)
    throw new Error("there isn't one settled bet on each evening in Paris");
  const [first] = settled;
  const [part1] = first!.parts;
  const earlier = days[0]!;
  return [
    `**One evening, two temperatures.** On ${formatPeriod(paid.period)} Paris's main airport reported ${before!.degrees} °C at ${before!.at}, **${high!.degrees} °C** at ${high!.at}, and ${after!.degrees} °C again at ${after!.at}. Polymarket ${link(`paid on ${paid.paid} °C`, event(paid))}, as its rules say, and shows a volume of ${dollars(paid.volume_usd)} for that day's high. One trader ${link("made $21,398 with a $119 bet", profit.url)}. A complaint about ${part(complaint.quote, "possible tampering")} with the weather service's equipment ${link("went to the airport police", complaint.url)}. The service's official record for the day says **${celsius(record.value)}**. On ${formatPeriod(earlier.paid.period)} Polymarket had ${link(`paid on ${earlier.paid.paid} °C`, event(earlier.paid))}, and the record says ${celsius(earlier.record.value)} (${link("both evenings", STORY)}).`,
    `First Print keeps both numbers on Stellar. We settled a test bet of our own on each day by both of them, with ${xlm(part1!.amount)} XLM on each. The question was the same: did it reach ${celsius(part1!.threshold)}?`,
    table(
      ["Paris", "By the airport's reports", "By the official record", "Settled in"],
      days.map((day) => {
        const { parts } = settled.find((b) => b.period === day.paid.period)!;
        const [byReports, byRecord] = parts;
        const txs = new Set(parts.map((p) => writeTx(d, p.decided?.tx)));
        return [
          formatPeriod(day.paid.period),
          `${celsius(day.reports.value)}: ${went(byReports!)}`,
          `${celsius(day.record.value)}: ${went(byRecord!)}`,
          [...txs].join(", "),
        ];
      }),
    ),
    `The days, the numbers and what Polymarket paid are real. The bets are ours: both sides are test accounts, and both numbers were out when we opened them. Neither the airport nor the weather service posts a hash, so these numbers are attested-only. That is why the bets took them from ${link("a contract that also asks GitHub", WITNESS)}.`,
  ].join("\n\n");
}

/** docs/EVIDENCE.md: the reports, what was paid and written, and how all other days compare. */
export function eveningsBlock(i: Inputs): string {
  const { polymarket, press, compared: c } = i.paris;
  const { calendar } = c;
  const far = calendar.further_apart.filter((d) => Math.abs(d.reports - d.record) > FAR);
  const days = evenings(i);
  const rows = days.flatMap(({ paid, reports, around }) =>
    around.map((r) => [
      `${formatPeriod(paid.period)}, ${r.at}`,
      r.degrees * 10 === Number(reports.value) ? `**${r.degrees} °C**` : `${r.degrees} °C`,
      `\`${r.text}\``,
    ]),
  );
  const said = [...new Set(press.map((p) => p.url))].map((url) => {
    const quotes = press.filter((p) => p.url === url);
    const [{ publisher, date }] = quotes as [ParisEvidence["press"][number]];
    return `- **${publisher}** wrote on ${link(date, url)}: ${quotes.map((p) => `“${p.quote}”`).join(" ")}`;
  });
  const count = (n: number) => thousands(String(n));
  return [
    table(["Paris time", "Temperature", "The airport's report"], rows),
    table(
      [
        "Day",
        "Highest report",
        "Polymarket paid on",
        "Paid at",
        "Volume shown",
        "The weather service's official record",
      ],
      days.map(({ paid, reports, record }) => [
        formatPeriod(paid.period),
        celsius(reports.value),
        link(`${paid.paid} °C`, event(paid)),
        isoUtc(paid.paid_at),
        dollars(paid.volume_usd),
        `**${celsius(record.value)}**`,
      ]),
    ),
    [
      `- **The rule.** “${polymarket.sentence}”`,
      ...said,
      `- **All other days.** The record's day runs from 6:00 to 6:00 UTC. With the reports cut the same way, ${count(c.days)} days from ${formatPeriod(c.from)} to ${formatPeriod(c.to)} have one for every half hour. On ${count(c.same)} of them the highest report is the record's number, rounded. On ${count(c.one_apart)} the record rounds to the next degree, and is never more than ${c.others_within} degrees away. The other ${c.further_apart.length} are the days above.`,
      `- **By the calendar day** in Paris, as Polymarket and \`REPORTS\` go, the two give the same degree on ${count(calendar.same)} of ${count(calendar.days)} days. On ${far.length} days, the two above among them, they are more than ${FAR} degrees apart, because a warm night can belong to another day in the record.`,
    ].join("\n"),
    `_${fetched(i.paris.retrieved_at, FILES)} The reports come from [Iowa State University's archive](${c.reports_url}), and the record is Météo-France's [daily climate data](https://www.data.gouv.fr/datasets/donnees-climatologiques-de-base-quotidiennes), under the Licence Ouverte 2.0. Comparing the two is our own work._`,
  ].join("\n\n");
}

/** docs/DEPLOYMENTS.md: the bets on both numbers of each day. */
export function betsBlock(i: Inputs): string {
  const d = i.days;
  const all = bets(d);
  if (!d || all.length === 0) return "No bets on Paris yet.";
  return table(
    ["Paris", "Number", "Pays at", "What happened", "Opened in", "Settled in"],
    all.flatMap((bet) =>
      bet.parts.map((p) => [
        formatPeriod(bet.period),
        p.on.map((on) => `\`${policy(on)}\``).join(", "),
        `${celsius(p.threshold)} or ${bet.cmp === "Gte" ? "more" : "less"}`,
        went(p),
        writeTx(d, bet.open_tx),
        p.decided ? writeTx(d, p.decided.tx) : "not yet",
      ]),
    ),
  );
}
