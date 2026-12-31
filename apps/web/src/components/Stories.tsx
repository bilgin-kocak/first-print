import { memo } from "react";
import type { Deployment } from "../data";
import { Evidence } from "./Evidence";
import { Feed } from "./Feed";
import { Markets } from "./Markets";
import { Notes } from "./Notes";
import { Outside } from "./Outside";
import { Payrolls } from "./Payrolls";
import { Pensions } from "./Pensions";
import { Revision } from "./Revision";
import { Rules } from "./Rules";
import { Section } from "./ui";

/** The longest of these don't show the time, so the page's clock doesn't render them again. */
const Still = {
  Notes: memo(Notes),
  Feed: memo(Feed),
  Evidence: memo(Evidence),
  Rules: memo(Rules),
  Revision: memo(Revision),
  Pensions: memo(Pensions),
};

/** Real contracts that had two official figures to pay on, and what our own ones on testnet did. */
export function Stories({ deployments, now }: { deployments: readonly Deployment[]; now: bigint }) {
  return (
    <Section
      id="stories"
      title="Real cases, and what we settled ourselves"
      say={
        <>
          Open a row for the whole story. Every figure links to its source, and every payment of
          ours to its transaction on testnet.
        </>
      }
    >
      <div className="folds">
        <Still.Evidence deployments={deployments} />
        <Markets deployments={deployments} now={now} />
        <Still.Notes deployments={deployments} />
        <Payrolls deployments={deployments} now={now} />
        <Outside deployments={deployments} />
        <Still.Feed />
        <Still.Rules />
        <Still.Revision />
        <Still.Pensions />
      </div>
    </Section>
  );
}
