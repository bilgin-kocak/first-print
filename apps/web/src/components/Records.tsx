import type { Deployment } from "../data";
import { onMore } from "../links";
import { Limits } from "./Limits";
import { OnChain } from "./OnChain";
import { Tests } from "./Tests";
import { Section } from "./ui";

/** How the code is checked, what it can't do yet, and every contract and transaction behind it. */
export function Records({ deployments }: { deployments: readonly Deployment[] }) {
  return (
    <Section
      id="records"
      title="Don’t take the page’s word for it"
      say={
        <>
          Its answers and statuses are read from contracts on Stellar while you look. The markets
          and notes that we settled, and the real cases behind them, are{" "}
          <a href={onMore("#stories")}>on the second page</a>.
        </>
      }
    >
      <Tests />
      <div className="folds">
        <Limits deployment={deployments.find((d) => d.kind === "live") ?? deployments[0]} />
        <OnChain deployments={deployments} />
      </div>
    </Section>
  );
}
