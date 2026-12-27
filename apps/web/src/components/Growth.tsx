import { commerceTx, explorer } from "../config";
import { GDP, type Deployment } from "../data";
import { day, labelName, periodName, scaled } from "../format";
import { CMP_WORDS, HEADLINE, headline } from "../question";
import { Prints } from "./Prints";
import { Ext, Stamp } from "./ui";

/** The first estimate is what the FirstPrint rule picks, so the page calls it by that name. */
const nameOf = (label: string) => (label === "ADV" ? "First print" : labelName(label));

/**
 * One question on US growth, and an official figure on each side of its threshold. The figures come
 * from BEA's documents and the outcomes from the demo run.
 */
export function Growth({ deployments }: { deployments: readonly Deployment[] }) {
  const demo = deployments.find((d) => d.kind === "demo");
  const sides = headline(deployments);
  const threshold = `${scaled(HEADLINE.threshold, GDP.scale)}%`;
  if (sides.length === 0) return null;
  return (
    <Prints
      question={`Was ${periodName(HEADLINE.period)} real GDP growth ${CMP_WORDS[HEADLINE.cmp]} ${threshold}?`}
      why="The US government published both figures, and both are official. The rule a contract named decides who gets paid."
      line={threshold}
      sides={sides.map((s) => ({
        name: nameOf(s.label),
        on: s.doc.extraction.released_at && day(s.doc.extraction.released_at),
        value: `${s.value}%`,
        stamp: <Stamp is={s.outcome} />,
        links: (
          <>
            <Ext href={s.doc.posting ? commerceTx(s.doc.posting.tx_hash) : undefined}>
              Government hash
            </Ext>
            {s.settleTx && (
              <Ext href={explorer(demo).tx(s.settleTx)}>Test market settled {s.outcome}</Ext>
            )}
          </>
        ),
      }))}
    />
  );
}
