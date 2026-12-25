/** What the question box asks the oracle (TryIt.tsx), and the words for its answers. */
import { useMemo } from "react";
import type { Policy, Resolution } from "@first-print/bindings/oracle";
import { policyText } from "@first-print/chain/records";
import { readResolution } from "./chain";
import type { Deployment } from "./data";
import type { Figure } from "./figures";
import { day, labelName, oneLine } from "./format";
import { endOfDay, knownValues, type KnownValue } from "./question";
import { useReadings, type Reading } from "./readings";

export type Answer = Reading<Resolution>;

export interface Rule {
  key: string;
  name: string;
  hint: string;
  policy: Policy;
}

/** Whether a period has versions to choose between. */
export const disagree = (d: Deployment, figure: Figure, period: number) =>
  new Set(knownValues(d, figure.series, period).map((k) => k.value)).size > 1;

export const isoDay = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);

/**
 * A day on which the first estimate was out and the second wasn't, so "as of" has something to say.
 */
export function defaultDay(known: readonly KnownValue[]): string {
  const [first, second] = known;
  if (!first) return isoDay(0);
  return isoDay(second ? (first.releasedAt + second.releasedAt) / 2 : first.releasedAt);
}

/** "2026-11-10" → "Nov 10, 2026", on one line. */
export const dayInWords = (iso: string) => oneLine(day(endOfDay(iso)));

/** The rules that name a version of a figure. */
export const versionRules = (figure: Figure): Rule[] => [
  {
    key: "FirstPrint",
    name: "First print",
    hint: "The first version, revised or not",
    policy: { tag: "FirstPrint", values: undefined },
  },
  ...figure.series.labels.slice(1).map((l): Rule => ({
    key: l,
    name: labelName(l),
    hint: "This version and no other",
    policy: { tag: "Label", values: [l] },
  })),
];

/** The rule that names a day, such as "2026-11-10". */
export const dateRule = (iso: string): Rule => ({
  key: "AsOf",
  name: "As of a date",
  hint: `The latest version on the oracle that was out by ${dayInWords(iso)}`,
  policy: { tag: "AsOf", values: [endOfDay(iso)] },
});

/**
 * Asks the oracle for one figure under each of `rules`. New `rules` are asked again, so memoize
 * them.
 */
export function useAnswers(
  deployment: Deployment | undefined,
  figure: Figure,
  period: number,
  rules: readonly Rule[],
) {
  const calls = useMemo(
    () =>
      deployment && period
        ? Object.fromEntries(
            rules.map(({ policy }) => [
              callKey(deployment, figure, period, policy),
              () => readResolution(deployment, figure.series.id, period, policy),
            ]),
          )
        : undefined,
    [deployment, figure, period, rules],
  );
  const read = useReadings(calls);
  return rules.map((r) => ({ ...r, a: read(callKey(deployment, figure, period, r.policy)) }));
}
const callKey = (d: Deployment | undefined, figure: Figure, period: number, p: Policy) =>
  `${d?.file}/${figure.series.id}/${period}/${policyText(p)}`;

/** What an answer rests on, in a few words. */
export function explain(figure: Figure, { key, a }: Rule & { a: Answer }): string {
  if (a.state === "loading") return "Asking the oracle";
  if (a.state === "failed") return "Couldn’t be read just now";
  const r = a.value;
  if (r.tag === "Ready") return `${labelName(r.values[1])}, ${oneLine(figure.value(r.values[0]))}`;
  if (r.tag === "Unavailable") return "This version was cancelled";
  return key === "AsOf" ? "No answer yet" : "No final version yet";
}

/** What the answers under all rules have in common. */
export function summary(answers: readonly Answer[], outcomes: number): string {
  if (outcomes > 1) return "Same question, opposite outcomes. Only the rule differs.";
  if (answers.some((a) => a.state === "loading")) return "Asking the oracle…";
  if (answers.some((a) => a.state === "failed"))
    return "Some answers couldn’t be read from the oracle. Reload the page to ask again.";
  const final = new Map(
    answers.flatMap((a) =>
      a.state === "ok" && a.value.tag === "Ready"
        ? [[a.value.values[1], a.value.values[0]] as const]
        : [],
    ),
  );
  if (final.size === 0) return "Nothing is final for this period yet.";
  if (final.size === 1)
    return "Only one version is final so far, so every rule that has an answer gives the same outcome.";
  if (new Set(final.values()).size === 1)
    return "The final versions all give the same figure, so no threshold splits them.";
  return "Every final version gives the same outcome at this threshold. Move the slider between two of them to split it.";
}
