/**
 * Links into the page: "#rules" names a part of it, "#ask=NHC_LANDFALL_MB/2015220" a question for
 * the oracle, "#account=…" a test account.
 */
import { useEffect, useState } from "react";
import { FIGURES, type Figure } from "./figures";
import { accountPart, linksAccount } from "./test-account";

export interface Asked {
  figure: Figure;
  period: number;
}

/** Parts of the page that have moved, by the name that older links have for them. */
const MOVED: Readonly<Record<string, string>> = {
  weather: "bets",
  next: "bets",
  settled: "cover",
};

export const askLink = (figure: Figure, period: number) => `#ask=${figure.series.id}/${period}`;

export function askedIn(hash: string): Asked | undefined {
  const [, id, period] = /^#ask=(\w+)\/(\d+)$/.exec(hash) ?? [];
  const figure = FIGURES.find((f) => f.series.id === id);
  return figure && { figure, period: Number(period) };
}

/** Whether a click opens the link in another tab or window, or saves it: it was made with a key. */
export const opensElsewhere = (
  e: Pick<MouseEvent, "ctrlKey" | "metaKey" | "shiftKey" | "altKey">,
) => e.ctrlKey || e.metaKey || e.shiftKey || e.altKey;

/**
 * Goes to a part of the page, for the keyboard as well. The browser does this itself for a link to
 * an id that is there.
 */
function goTo(target: HTMLElement) {
  target.scrollIntoView();
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
}

/**
 * Shows what the address or a clicked link names, opening the folds around it. Returns the last
 * question asked that way.
 */
export function useLinks(): Asked | undefined {
  const [asked, setAsked] = useState<Asked>();
  useEffect(() => {
    function follow(hash: string, scroll: boolean) {
      const question = askedIn(hash);
      if (question) setAsked(question);
      const account = linksAccount(hash);
      const name = question ? "try" : account ? accountPart(hash) : hash.slice(1);
      const moved = MOVED[name];
      const target = document.getElementById(moved ?? name);
      if (!target) return;
      for (let e: HTMLElement | null = target; e; e = e.parentElement)
        if (e instanceof HTMLDetailsElement) e.open = true;
      if (question || account || moved || scroll) goTo(target);
    }
    const onHash = () => follow(window.location.hash, false);
    // A second click on a link doesn't change the address, but the visitor may have closed what it
    // opened.
    const onClick = (e: MouseEvent) => {
      if (opensElsewhere(e)) return;
      const link =
        e.target instanceof Element ? e.target.closest<HTMLAnchorElement>('a[href^="#"]') : null;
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
