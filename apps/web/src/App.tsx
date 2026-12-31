import { memo } from "react";
import { betting } from "./bets";
import { useNow } from "./clock";
import { DEPLOYMENTS, type Deployment } from "./data";
import { useLinks } from "./links";
import { Attack } from "./components/Attack";
import { Bets } from "./components/Bets";
import { Boundary } from "./components/Boundary";
import { Build } from "./components/Build";
import { Cases } from "./components/Cases";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { Hero } from "./components/Hero";
import { Often } from "./components/Often";
import { Records } from "./components/Records";
import { Timeline } from "./components/Timeline";
import { TryIt } from "./components/TryIt";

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

  return (
    <>
      <Header betting={betting(deployment, now)} />
      <main>
        <Boundary>
          <Still.Hero deployment={deployment} />
        </Boundary>
        <Boundary id="timeline">
          <Timeline deployments={deployments} now={now} />
        </Boundary>
        <Boundary id="often">
          <Still.Often deployment={deployment} />
        </Boundary>
        <Boundary id="try">
          <TryIt deployment={deployment} asked={asked} />
        </Boundary>
        <Boundary id="attack">
          <Attack deployment={deployment} demo={deployments.find((d) => d.kind === "demo")} />
        </Boundary>
        <Boundary id="bets">
          <Bets deployment={deployment} now={now} />
        </Boundary>
        <Boundary id="cases">
          <Still.Cases deployments={deployments} />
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
