import { memo } from "react";
import type { Deployment } from "../data";
import { Feed } from "./Feed";
import { Limits } from "./Limits";
import { Markets } from "./Markets";
import { OnChain } from "./OnChain";
import { Outside } from "./Outside";
import { Payrolls } from "./Payrolls";

/** The two longest of these don't show the time, so the page's clock doesn't render them again. */
const Still = { Feed: memo(Feed), OnChain: memo(OnChain) };

/** What stands behind the page, for anyone who would rather read the chain than the page. */
export function Records({ deployments, now }: { deployments: readonly Deployment[]; now: bigint }) {
  return (
    <section id="records" className="band" aria-labelledby="records-h">
      <div className="wrap">
        <div className="say">
          <h2 id="records-h">Don’t take the page’s word for it</h2>
          <p>
            Its answers, statuses and markets are read from contracts on Stellar while you look. Open a row for the transactions and
            the sources behind it.
          </p>
        </div>
        <div className="folds">
          <Markets deployments={deployments} now={now} />
          <Outside deployments={deployments} />
          <Still.Feed />
          <Payrolls deployments={deployments} now={now} />
          <Still.OnChain deployments={deployments} />
          <Limits deployment={deployments.find((d) => d.kind === "live") ?? deployments[0]} />
        </div>
      </div>
    </section>
  );
}
