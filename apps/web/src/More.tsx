/** The second page: what else contracts can do with numbers that get corrected. */
import { memo } from "react";
import { betting } from "./bets";
import { useNow } from "./clock";
import type { Deployment } from "./data";
import { useLinks } from "./links";
import { SHOWN } from "./shown";
import { Attack } from "./components/Attack";
import { Bets } from "./components/Bets";
import { Boundary } from "./components/Boundary";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { Often } from "./components/Often";
import { Stories } from "./components/Stories";
import { Storms } from "./components/Storms";
import { TryIt } from "./components/TryIt";

/**
 * The clock renders the page again every five seconds, and so does a question that a link asks.
 * These parts have nothing to do with either.
 */
const Still = {
  Storms: memo(Storms),
  Often: memo(Often),
  TryIt: memo(TryIt),
  Attack: memo(Attack),
};

export function More({ deployments = SHOWN }: { deployments?: readonly Deployment[] }) {
  const [deployment] = deployments;
  const now = useNow();
  const asked = useLinks("more");

  return (
    <>
      <Header page="more" betting={betting(deployment, now)} />
      <main>
        <Boundary id="aid">
          <Still.Storms deployment={deployment} />
        </Boundary>
        <Boundary id="bets">
          <Bets deployment={deployment} now={now} />
        </Boundary>
        <Boundary id="often">
          <Still.Often deployment={deployment} />
        </Boundary>
        <Boundary id="try">
          <Still.TryIt deployment={deployment} asked={asked} />
        </Boundary>
        <Boundary id="attack">
          <Still.Attack deployment={deployment} demo={deployments.find((d) => d.kind === "demo")} />
        </Boundary>
        <Boundary id="stories">
          <Stories deployments={deployments} now={now} />
        </Boundary>
      </main>
      <Footer />
    </>
  );
}
