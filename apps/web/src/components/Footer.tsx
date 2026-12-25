import { REPO_URL } from "../config";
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
            Open-source code extracts the values from BEA’s PDFs and checks each file against the
            hash Commerce posted. Anyone can repeat it with <code>pnpm fp verify</code>. In this
            version the author runs the attestors and resolves disputes.
          </p>
          <nav aria-label="More">
            <Ext href={REPO_URL}>GitHub</Ext>
            <Ext href={`${REPO_URL}/blob/main/docs/TRUST_MODEL.md`}>Trust model</Ext>
            <Ext href={`${REPO_URL}/blob/main/docs/COSTS.md`}>Costs</Ext>
            <a href="#try">Try it</a>
            <a href="#markets">Markets</a>
          </nav>
        </div>
      </div>
    </footer>
  );
}
