import { memo, useRef } from "react";
import { useNow } from "./clock";
import type { Deployment } from "./data";
import { useLinks } from "./links";
import { SHOWN } from "./shown";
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
const Still = {
  Hero: memo(Hero),
  Cases: memo(Cases),
  Keys: memo(Keys),
  Build: memo(Build),
  Records: memo(Records),
};

/** The first page. More.tsx is the second. */
export function App({ deployments = SHOWN }: { deployments?: readonly Deployment[] }) {
  // The live oracle comes first when the build has one.
  const [deployment] = deployments;
  const now = useNow();
  const demo = useRef<HTMLButtonElement>(null);
  useLinks("main");

  return (
    <>
      <Header demo={demo} />
      <main>
        <Boundary id="bet">
          <Still.Hero deployment={deployment} start={demo} />
        </Boundary>
        <Boundary id="cases">
          <Still.Cases deployments={deployments} />
        </Boundary>
        <Boundary id="keys">
          <Still.Keys deployment={deployment} />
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
