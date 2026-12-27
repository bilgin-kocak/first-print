import { memo, useEffect, useState } from "react";
import { DEPLOYMENTS, type Deployment } from "./data";
import { useLinks } from "./links";
import { betting } from "./next";
import { Attack } from "./components/Attack";
import { Boundary } from "./components/Boundary";
import { Build } from "./components/Build";
import { Cases } from "./components/Cases";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { Hero } from "./components/Hero";
import { Next } from "./components/Next";
import { Notes } from "./components/Notes";
import { Often } from "./components/Often";
import { Records } from "./components/Records";
import { Timeline } from "./components/Timeline";
import { TryIt } from "./components/TryIt";

/**
 * The clock renders the page again every five seconds. These parts are long and don't show the
 * time, so they sit it out.
 */
const Still = { Hero: memo(Hero), Often: memo(Often), Cases: memo(Cases) };

function useNow(): bigint {
  const [now, setNow] = useState(() => BigInt(Math.floor(Date.now() / 1000)));
  useEffect(() => {
    const t = setInterval(() => setNow(BigInt(Math.floor(Date.now() / 1000))), 5000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/**
 * `?deployment=testnet.json` narrows the page to one deployment file, for example your own `pnpm
 * demo` run.
 */
export function wanted(all: readonly Deployment[], search: string): readonly Deployment[] {
  const file = new URLSearchParams(search).get("deployment");
  const one = all.filter((d) => d.file === file);
  return one.length ? one : all;
}

const SHOWN = wanted(DEPLOYMENTS, window.location.search);

export function App({ deployments = SHOWN }: { deployments?: readonly Deployment[] }) {
  // The live oracle comes first when the build has one.
  const [deployment] = deployments;
  const now = useNow();
  const asked = useLinks();
  const bets = betting(deployment, now);

  return (
    <>
      <Header betting={bets} />
      <main>
        <Boundary>
          <Still.Hero deployments={deployments} betting={bets} />
        </Boundary>
        <Boundary id="try">
          <TryIt deployment={deployment} asked={asked} />
        </Boundary>
        <Boundary id="often">
          <Still.Often deployment={deployment} />
        </Boundary>
        <Boundary id="cases">
          <Still.Cases deployments={deployments} />
        </Boundary>
        <Boundary id="next">
          <Next deployment={deployment} now={now} />
        </Boundary>
        <Boundary id="note">
          <Notes deployments={deployments} />
        </Boundary>
        <Boundary id="timeline">
          <Timeline deployment={deployment} now={now} />
        </Boundary>
        <Boundary id="attack">
          <Attack deployment={deployment} demo={deployments.find((d) => d.kind === "demo")} />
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
