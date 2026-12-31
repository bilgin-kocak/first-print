import { REPO_URL } from "../config";
import { onMain, onMore } from "../links";
import { Ext } from "./ui";

export function Footer() {
  return (
    <footer className="bottom">
      <div className="wrap">
        <p className="bottom-line">
          Official numbers get revised. Choose which version counts before the money moves.
        </p>
        <div className="bottom-row">
          <p>
            Open-source code reads the numbers in the official files, and checks each GDP report
            against the hash that the US Commerce Department posted. Anyone can repeat it with{" "}
            <code>pnpm fp verify</code>. In this version the author runs the attestors and resolves
            disputes.
          </p>
          <nav aria-label="More">
            <Ext href={REPO_URL}>GitHub</Ext>
            <Ext href={`${REPO_URL}/blob/main/docs/TRUST_MODEL.md`}>Trust model</Ext>
            <Ext href={`${REPO_URL}/blob/main/docs/COSTS.md`}>Costs</Ext>
            <a href={onMain("#try")}>Ask the oracle</a>
            <a href={onMore("#markets")}>Markets</a>
          </nav>
        </div>
      </div>
    </footer>
  );
}
