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
import { Often } from "./components/Often";
import { Records } from "./components/Records";
import { Timeline } from "./components/Timeline";
import { TryIt } from "./components/TryIt";

/**
 * The clock renders the page again every five seconds, and so does a question that a link asks.
 * These parts are long and have nothing to do with either, so they sit it out.
 */
const Still = {
  Hero: memo(Hero),
  Cases: memo(Cases),
  Keys: memo(Keys),
  Build: memo(Build),
  Records: memo(Records),
  Often: memo(Often),
  TryIt: memo(TryIt),
};

/** The first page. More.tsx is the second. */
export function App({ deployments = SHOWN }: { deployments?: readonly Deployment[] }) {
  // The live oracle comes first when the build has one.
  const [deployment] = deployments;
  const now = useNow();
  const asked = useLinks("main");

  return (
    <>
      <Header betting={betting(deployment, now)} />
      <main>
        <Boundary id="bet">
          <Still.Hero deployments={deployments} />
        </Boundary>
        <Boundary id="often">
          <Still.Often deployment={deployment} />
        </Boundary>
        <Boundary id="try">
          <Still.TryIt deployment={deployment} asked={asked} />
        </Boundary>
        <Boundary id="bets">
          <Bets deployment={deployment} now={now} />
        </Boundary>
        <Boundary id="keys">
          <Still.Keys deployment={deployment} />
        </Boundary>
        <Boundary id="cases">
          <Still.Cases deployments={deployments} />
        </Boundary>
        <Boundary id="timeline">
          <Timeline deployments={deployments} now={now} />
        </Boundary>
        <Boundary id="build">
          <Still.Build deployment={deployment} />
        </Boundary>
        <Boundary id="records">
          <Still.Records deployments={deployments} />
        </Boundary>
      </main>
      <Footer />
    </>
  );
}
