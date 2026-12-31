import aid from "../../../../fixtures/cases/aid-on-stellar.json";
import landfalls from "../../../../fixtures/cases/landfalls.json";
import bond from "../../../../fixtures/cases/mexico-storm-bond-2015.json";
import { daysBetween } from "../aid";
import { REPO_URL } from "../config";
import { PATRICIA, firstOut, stormDoc, type Deployment } from "../data";
import { onMain } from "../links";
import { StormAid } from "./StormAid";
import { Ext } from "./ui";

/** How long Mexico's bond waited, because its terms named the final report. */
const WAITED = daysBetween(
  stormDoc(PATRICIA, "UPDATE")!.released_at,
  firstOut(stormDoc(PATRICIA, "REPORT")!),
);
const { differ, compared, largest_mb } = landfalls.totals;

/** The opening of the second page: storm aid that names both of its numbers. */
export function Storms({ deployment }: { deployment?: Deployment }) {
  return (
    <section className="hero wrap" aria-labelledby="storms-h">
      <h1 id="storms-h">Official numbers get corrected. Pay on the first, the final, or both.</h1>
      <StormAid deployment={deployment}>
        <p>
          A hurricane’s official strength is out the same day. The final report comes months later
          and can say something else. <a href={onMain()}>First Print</a> is an oracle on Stellar
          that keeps both, so a smart contract can send half the aid at once and the rest when the
          number is final.
        </p>
      </StormAid>
      <ul className="stakes">
        <li>
          <strong>${aid.usd_millions} million</strong> in USDC had gone to{" "}
          {aid.households.toLocaleString("en-US")} households in {aid.country} over Stellar by the
          second year of{" "}
          <Ext href={aid.quotes.paid.source_url}>the UN refugee agency’s cash programme</Ext>.
        </li>
        <li>
          <strong>{WAITED} days</strong> is how long Mexico’s storm bond waited for Patricia’s final
          report, because its terms named that one.{" "}
          <a href={onMain("#cases")}>It paid ${bond.usd_millions_paid} million</a>.
        </li>
        <li>
          <strong>
            {differ} of {compared}
          </strong>{" "}
          major hurricanes since {landfalls.storms[0]!.landfall.at.slice(0, 4)} have another
          pressure at landfall in the final report than in the first bulletin, by up to {largest_mb}{" "}
          mb.{" "}
          <Ext href={`${REPO_URL}/blob/main/docs/EVIDENCE.md#how-often-the-final-report-differs`}>
            The count
          </Ext>
        </li>
      </ul>
    </section>
  );
}
