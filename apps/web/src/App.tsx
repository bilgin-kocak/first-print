import { memo } from "react";
import { betting } from "./bets";
import { useNow } from "./clock";
import type { Deployment } from "./data";
import { useLinks } from "./links";
import { SHOWN } from "./shown";
import { Bets } from "./components/Bets";
import { Boundary } from "./components/Boundary";
import { Build } from "./components/Build";
import { Cases } from "./components/Cases";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { Hero } from "./components/Hero";
import { Keys } from "./components/Keys";
import { Records } from "./components/Records";
import { Timeline } from "./components/Timeline";

/**
 * The clock renders the page again every five seconds. These parts are long and don't show the
 * time, so they sit it out.
 */
const Still = { Hero: memo(Hero), Keys: memo(Keys), Cases: memo(Cases) };

/** The first page. More.tsx is the second. */
export function App({ deployments = SHOWN }: { deployments?: readonly Deployment[] }) {
  // The live oracle comes first when the build has one.
  const [deployment] = deployments;
  const now = useNow();
  useLinks("main");

  return (
    <>
      <Header betting={betting(deployment, now)} />
      <main>
        <Boundary id="bet">
          <Still.Hero deployment={deployment} />
        </Boundary>
        <Boundary id="keys">
          <Still.Keys deployment={deployment} />
        </Boundary>
        <Boundary id="timeline">
          <Timeline deployments={deployments} now={now} />
        </Boundary>
        <Boundary id="cases">
          <Still.Cases deployments={deployments} />
        </Boundary>
        <Boundary id="bets">
          <Bets deployment={deployment} now={now} />
        </Boundary>
        <Boundary id="build">
          <Build deployment={deployment} />
        </Boundary>
        <Boundary id="records">
          <Records deployments={deployments} now={now} />
        </Boundary>
      </main>
      <Footer />
    </>
  );
}
