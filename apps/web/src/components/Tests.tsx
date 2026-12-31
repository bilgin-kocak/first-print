import { REPO_URL } from "../config";
import { Ext } from "./ui";

/**
 * How the code is checked. The mistakes are those of the last run of .github/workflows/mutants.yml
 * before the witness was deployed, on December 31, 2026.
 */
export function Tests() {
  return (
    <ul className="stakes tests" aria-label="How the code is checked">
      <li>
        <strong>Every line</strong> of the contracts is run by the tests, on every change.{" "}
        <Ext href={`${REPO_URL}/actions/workflows/ci.yml`}>The runs</Ext>
      </li>
      <li>
        <strong>811 mistakes</strong> were put into the contracts on purpose, one at a time. The
        tests caught all 730 that compile.{" "}
        <Ext href={`${REPO_URL}/actions/workflows/mutants.yml`}>The runs</Ext>
      </li>
      <li>
        <strong>Signed builds</strong> let you check that the oracle on testnet runs{" "}
        <Ext href={`${REPO_URL}#check-that-the-live-oracle-runs-this-code`}>this repo’s code</Ext>.
      </li>
    </ul>
  );
}
