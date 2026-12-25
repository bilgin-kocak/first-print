/** Links into the page: "#rules" names a part of it, and "#ask=NHC_LANDFALL_MB/2015220" a question for the oracle. */
import { useEffect, useState } from "react";
import { FIGURES, type Figure } from "./figures";

export interface Asked {
  figure: Figure;
  period: number;
}

export const askLink = (figure: Figure, period: number) => `#ask=${figure.series.id}/${period}`;

export function askedIn(hash: string): Asked | undefined {
  const [, id, period] = /^#ask=(\w+)\/(\d+)$/.exec(hash) ?? [];
  const figure = FIGURES.find((f) => f.series.id === id);
  return figure && { figure, period: Number(period) };
}

/** Shows what the address or a clicked link names, opening the folds around it. Returns the last question asked that way. */
export function useLinks(): Asked | undefined {
  const [asked, setAsked] = useState<Asked>();
  useEffect(() => {
    function follow(hash: string, scroll: boolean) {
      const question = askedIn(hash);
      if (question) setAsked(question);
      const target = document.getElementById(question ? "try" : hash.slice(1));
      for (let e = target; e; e = e.parentElement) if (e instanceof HTMLDetailsElement) e.open = true;
      if (question || scroll) target?.scrollIntoView();
    }
    const onHash = () => follow(window.location.hash, false);
    // A second click on a link doesn't change the address, but the visitor may have closed what it opened.
    const onClick = (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>('a[href^="#"]') : null;
      if (link) follow(link.hash, false);
    };
    // The browser looks for the section before React has rendered it.
    follow(window.location.hash, true);
    window.addEventListener("hashchange", onHash);
    document.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("hashchange", onHash);
      document.removeEventListener("click", onClick);
    };
  }, []);
  return asked;
}
