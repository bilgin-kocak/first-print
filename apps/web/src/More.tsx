/** The second page: what else contracts can do with numbers that get corrected. */
import { memo } from "react";
import { useNow } from "./clock";
import type { Deployment } from "./data";
import { useLinks } from "./links";
import { SHOWN } from "./shown";
import { Attack } from "./components/Attack";
import { Boundary } from "./components/Boundary";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { ParisBet } from "./components/ParisBet";
import { Stories } from "./components/Stories";
import { Storms } from "./components/Storms";

/** The clock renders the page again every five seconds. These parts have nothing to do with it. */
const Still = {
  Storms: memo(Storms),
  ParisBet: memo(ParisBet),
  Attack: memo(Attack),
};

export function More({ deployments = SHOWN }: { deployments?: readonly Deployment[] }) {
  const [deployment] = deployments;
  const now = useNow();
  useLinks("more");

  return (
    <>
      <Header page="more" />
      <main>
        <Boundary id="aid">
          <Still.Storms deployment={deployment} />
        </Boundary>
        <Boundary id="paris">
          <Still.ParisBet deployment={deployment} />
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
