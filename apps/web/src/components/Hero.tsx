import { useState, type PointerEvent } from "react";
import { commerceTx, explorer } from "../config";
import { GDP, LABEL_NAMES, periodName, scaled, type Deployment } from "../data";
import { CMP_WORDS, HEADLINE, headline } from "../question";
import { Plates } from "./Plates";
import { Ext, Stamp, day } from "./ui";

/** The first estimate is what the FirstPrint rule picks, so the page calls it by that name from the start. */
const NAMES: Record<string, string> = { ...LABEL_NAMES, ADV: "First print" };

/** The opening example: one question, two official answers. Values come from BEA's documents, outcomes from the demo run. */
export function Hero({ deployments }: { deployments: readonly Deployment[] }) {
  const demo = deployments.find((d) => d.kind === "demo");
  const sides = headline(deployments);
  const [first, second] = sides;
  const [kept, setKept] = useState<string>();
  const [pointed, setPointed] = useState<string>();
  const alone = pointed ?? kept;

  /** Touch has no hover: a tap already sets `kept`. */
  const point = (label: string | undefined) => (e: PointerEvent) => {
    if (e.pointerType !== "touch") setPointed(label);
  };

  return (
    <section className="hero wrap" aria-labelledby="hero-h">
      <div className="hero-say">
        <h1 id="hero-h">When reality gets revised, which version should your smart contract believe?</h1>
        <div>
          <p>
            First Print keeps every official version of a statistic on Stellar. Each contract names the version it pays on,
            before any money moves.
          </p>
          <p className="actions">
            <a className="button" href="#try">
              Try it live
            </a>
            <a href="#timeline">Verify a document</a>
          </p>
        </div>
      </div>

      {first && second && (
        <div className="hero-show">
          <Plates
            first={`${first.value}%`}
            second={`${second.value}%`}
            alone={alone === undefined ? undefined : alone === first.label ? "first" : "second"}
          />
          <div className="fork" role="group" aria-label="One question, two official answers">
            <div className="fork-question">
              <p>
                Was {periodName(HEADLINE.period)} real GDP growth {CMP_WORDS[HEADLINE.cmp]} {scaled(HEADLINE.threshold, GDP.scale)}%?
              </p>
              <p className="quiet">The US government published both figures, and both are official. The rule a contract named decides who gets paid.</p>
            </div>
            <div className="prints">
              {sides.map((s) => (
                <div key={s.label} className={`print ${s === first ? "print-first" : "print-second"}`}>
                  <button
                    type="button"
                    aria-pressed={kept === s.label}
                    title={kept === s.label ? "Show both prints" : "Show this print alone"}
                    onClick={() => setKept(kept === s.label ? undefined : s.label)}
                    onPointerEnter={point(s.label)}
                    onPointerLeave={point(undefined)}
                  >
                    <span className="print-name">
                      {NAMES[s.label]}
                      {s.doc.extraction.released_at && <span>{day(s.doc.extraction.released_at)}</span>}
                    </span>
                    <span className="print-value">{s.value}%</span>
                    <Stamp is={s.yes ? "yes" : "no"}>{s.yes ? "YES" : "NO"}</Stamp>
                  </button>
                  <p className="quiet links">
                    <Ext href={s.doc.posting ? commerceTx(s.doc.posting.tx_hash) : undefined}>Government hash</Ext>
                    {s.settleTx && <Ext href={explorer(demo).tx(s.settleTx)}>Market settled {s.yes ? "YES" : "NO"}</Ext>}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
