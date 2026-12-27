import { memo, useMemo } from "react";
import { useNow } from "./clock";
import { DEPLOYMENTS, type Deployment } from "./data";
import { useLinks } from "./links";
import { betting } from "./next";
import { dayPairs } from "./weather";
import { Attack } from "./components/Attack";
import { Boundary } from "./components/Boundary";
import { Build } from "./components/Build";
import { Cases } from "./components/Cases";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { Hero } from "./components/Hero";
import { Next } from "./components/Next";
import { Often } from "./components/Often";
import { Records } from "./components/Records";
import { Timeline } from "./components/Timeline";
import { TryIt } from "./components/TryIt";
import { Weather } from "./components/Weather";

/**
 * The clock renders the page again every five seconds. These parts are long and don't show the
 * time, so they sit it out.
 */
const Still = { Hero: memo(Hero), Often: memo(Often), Cases: memo(Cases) };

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
  const days = useMemo(() => (deployment ? dayPairs(deployment) : []), [deployment]);
  const weather = days.some((p) => now < p.closesAt);

  return (
    <>
      <Header weather={days.length > 0} betting={bets} />
      <main>
        <Boundary>
          <Still.Hero deployment={deployment} betting={weather} />
        </Boundary>
        <Boundary id="weather">
          <Weather deployment={deployment} now={now} />
        </Boundary>
        <Boundary id="timeline">
          <Timeline deployments={deployments} now={now} />
        </Boundary>
        <Boundary id="try">
          <TryIt deployment={deployment} asked={asked} />
        </Boundary>
        <Boundary id="often">
          <Still.Often deployment={deployment} />
        </Boundary>
        <Boundary id="next">
          <Next deployment={deployment} now={now} />
        </Boundary>
        <Boundary id="cases">
          <Still.Cases deployments={deployments} />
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
