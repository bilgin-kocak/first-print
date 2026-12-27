import { memo } from "react";
import type { Deployment } from "../data";
import { Feed } from "./Feed";
import { Limits } from "./Limits";
import { Markets } from "./Markets";
import { Notes } from "./Notes";
import { OnChain } from "./OnChain";
import { Outside } from "./Outside";
import { Payrolls } from "./Payrolls";
import { Section } from "./ui";

/** The longest of these don't show the time, so the page's clock doesn't render them again. */
const Still = { Notes: memo(Notes), Feed: memo(Feed), OnChain: memo(OnChain) };

/** What stands behind the page, for anyone who would rather read the chain than the page. */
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
      <div className="folds">
        <Markets deployments={deployments} now={now} />
        <Still.Notes deployments={deployments} />
        <Outside deployments={deployments} />
        <Still.Feed />
        <Payrolls deployments={deployments} now={now} />
        <Still.OnChain deployments={deployments} />
        <Limits deployment={deployments.find((d) => d.kind === "live") ?? deployments[0]} />
      </div>
    </Section>
  );
}
