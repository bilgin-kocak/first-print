import { memo } from "react";
import type { Deployment } from "../data";
import { Evidence } from "./Evidence";
import { Feed } from "./Feed";
import { Limits } from "./Limits";
import { Markets } from "./Markets";
import { Notes } from "./Notes";
import { OnChain } from "./OnChain";
import { Outside } from "./Outside";
import { Payrolls } from "./Payrolls";
import { Pensions } from "./Pensions";
import { Revision } from "./Revision";
import { Rules } from "./Rules";
import { Tests } from "./Tests";
import { Section } from "./ui";

/** The longest of these don't show the time, so the page's clock doesn't render them again. */
const Still = {
  OnChain: memo(OnChain),
  Notes: memo(Notes),
  Feed: memo(Feed),
  Evidence: memo(Evidence),
  Rules: memo(Rules),
  Revision: memo(Revision),
  Pensions: memo(Pensions),
};

/**
 * What stands behind the page: every transaction, and the longer stories of cases like those in
 * Cases.tsx.
 */
export function Records({ deployments, now }: { deployments: readonly Deployment[]; now: bigint }) {
  return (
    <Section
      id="records"
      title="Don’t take the page’s word for it"
      say={
        <>
          Its answers, statuses and markets are read from contracts on Stellar while you look. Open
          a row for the transactions and the sources behind it.
        </>
      }
    >
      <Tests />
      <div className="folds">
        <Limits deployment={deployments.find((d) => d.kind === "live") ?? deployments[0]} />
        <Markets deployments={deployments} now={now} />
        <Still.OnChain deployments={deployments} />
        <Payrolls deployments={deployments} now={now} />
        <Still.Notes deployments={deployments} />
        <Outside deployments={deployments} />
        <Still.Feed />
        <Still.Evidence deployments={deployments} />
        <Still.Rules />
        <Still.Revision />
        <Still.Pensions />
      </div>
    </Section>
  );
}
