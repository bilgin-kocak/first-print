import { useEffect, useState } from "react";
import { DEPLOYMENTS, type Deployment } from "./data";
import { Attack } from "./components/Attack";
import { Build } from "./components/Build";
import { Evidence } from "./components/Evidence";
import { Feed } from "./components/Feed";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { Hero } from "./components/Hero";
import { Markets } from "./components/Markets";
import { Next } from "./components/Next";
import { Notes } from "./components/Notes";
import { Often } from "./components/Often";
import { OnChain } from "./components/OnChain";
import { Outside } from "./components/Outside";
import { Payrolls } from "./components/Payrolls";
import { Revision } from "./components/Revision";
import { Rules } from "./components/Rules";
import { TamperPanel } from "./components/TamperPanel";
import { Timeline } from "./components/Timeline";
import { TryIt } from "./components/TryIt";

function useNow(): bigint {
  const [now, setNow] = useState(() => BigInt(Math.floor(Date.now() / 1000)));
  useEffect(() => {
    const t = setInterval(() => setNow(BigInt(Math.floor(Date.now() / 1000))), 5000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** The browser looks for #section before React has rendered it, so a link to one would stay at the top. */
function useLinkedSection(): void {
  useEffect(() => {
    const open = () => {
      const target = document.getElementById(window.location.hash.slice(1));
      if (target instanceof HTMLDetailsElement) target.open = true;
      return target;
    };
    open()?.scrollIntoView();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);
}

/** `?deployment=testnet.json` narrows the page to one deployment file, for example your own `pnpm demo` run. */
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
  useLinkedSection();

  return (
    <>
      <Header />
      <main>
        <Hero deployments={deployments} />
        <TryIt deployment={deployment} />
        <Next deployment={deployment} now={now} />
        <Often />
        <Revision />
        <Evidence deployments={deployments} />
        <Rules />
        <Notes deployments={deployments} />
        <Timeline deployment={deployment} now={now} />
        <TamperPanel />
        <Attack deployment={deployment} />
        <Feed />
        <Build deployment={deployment} />
        <Outside deployments={deployments} />
        <Markets deployments={deployments} />
        <Payrolls deployments={deployments} now={now} />
        <OnChain deployments={deployments} />
      </main>
      <Footer />
    </>
  );
}
