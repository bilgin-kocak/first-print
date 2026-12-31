import correction from "../../../../fixtures/cases/us-cpi-error-2000.json";
import { REPO_URL } from "../config";
import { day } from "../format";
import { Ext, Fold } from "./ui";

/**
 * One correction with two answers: the bonds kept the first figure, and the pensions got the rest.
 */
export function Pensions() {
  const { increase, law, payment } = correction.pensions;
  return (
    <Fold
      id="pensions"
      title={`In ${payment.date.slice(0, 4)} the US paid pensioners the difference`}
      say={`About ${payment.people} people, after an act of Congress`}
    >
      <p className="fold-say">
        In 2000 the US found an error in its consumer price index. Pensions had risen by{" "}
        {increase.paid}, and with the corrected index it would have been {increase.corrected}. Bonds
        that follow the same index stayed on the first figures, because their rules said so. For
        pensions, a law of {day(law.date)} paid the difference. <a href="#swap">A swap</a> does that
        by itself.{" "}
        <Ext href={`${REPO_URL}/blob/main/docs/EVIDENCE.md#in-2000-one-correction-had-two-answers`}>
          The sources
        </Ext>
      </p>
    </Fold>
  );
}
