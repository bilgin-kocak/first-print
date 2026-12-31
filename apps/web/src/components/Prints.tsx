import type { ReactNode } from "react";

/** One of two official figures. */
export interface Print {
  name: string;
  /** When it came out. */
  on?: string;
  value: ReactNode;
  /** What it meant for the money. */
  stamp: ReactNode;
  links: ReactNode;
}

/** Two official figures for one thing: the first in red and the later one in blue. */
export function Prints({
  question,
  why,
  line,
  sides,
}: {
  question: string;
  why: ReactNode;
  /** What stands on the line between them. */
  line: string;
  sides: readonly Print[];
}) {
  return (
    <div className="fork" role="group" aria-label="One question, two official answers">
      <p className="fork-question">{question}</p>
      <p className="fork-why">{why}</p>
      <div className="prints">
        <p className="prints-line" aria-hidden="true">
          <span>{line}</span>
        </p>
        {sides.map((s) => (
          <div key={s.name} className="print">
            <p className="print-name">
              {s.name} {s.on && <span>{s.on}</span>}
            </p>
            <p className="print-value">{s.value}</p>
            {s.stamp}
            <p className="quiet links">{s.links}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
