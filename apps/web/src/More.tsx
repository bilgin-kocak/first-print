/** The second page: what else contracts can do with numbers that get corrected. */
import { memo } from "react";
import type { Deployment } from "./data";
import { useLinks } from "./links";
import { SHOWN } from "./shown";
import { Attack } from "./components/Attack";
import { Boundary } from "./components/Boundary";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { Often } from "./components/Often";
import { Storms } from "./components/Storms";
import { TryIt } from "./components/TryIt";

/** A question that a link asks renders the page again. These parts have nothing to do with it. */
const Still = { Storms: memo(Storms), Often: memo(Often), Attack: memo(Attack) };

export function More({ deployments = SHOWN }: { deployments?: readonly Deployment[] }) {
  const [deployment] = deployments;
  const asked = useLinks("more");

  return (
    <>
      <Header page="more" />
      <main>
        <Boundary id="aid">
          <Still.Storms deployment={deployment} />
        </Boundary>
        <Boundary id="often">
          <Still.Often deployment={deployment} />
        </Boundary>
        <Boundary id="try">
          <TryIt deployment={deployment} asked={asked} />
        </Boundary>
        <Boundary id="attack">
          <Still.Attack deployment={deployment} demo={deployments.find((d) => d.kind === "demo")} />
        </Boundary>
      </main>
      <Footer />
    </>
  );
}
