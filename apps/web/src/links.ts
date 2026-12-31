/**
 * Links into the two pages: "#rules" names a part of one, "#ask=NHC_LANDFALL_MB/2015220" a question
 * for the oracle, "#account=…" a test account.
 */
import { useEffect, useState } from "react";
import { FIGURES, type Figure } from "./figures";
import { accountPart, linksAccount } from "./test-account";

export interface Asked {
  figure: Figure;
  period: number;
}

/** App.tsx and More.tsx. */
export type Page = "main" | "more";

/** The parts of the second page. Every other name belongs to the first one. */
const ON_MORE: ReadonlySet<string> = new Set([
  "aid",
  "bets",
  "days",
  "heat",
  "often",
  "cover",
  "standing",
  "cover-next",
  "reports",
  "try",
  "open",
  "attack",
  "stories",
  "markets",
  "evidence",
  "note",
  "swap",
  "payrolls",
  "outside",
  "feed",
  "rules",
  "court",
  "revision",
  "pensions",
]);

/** Other names of parts: what older links call them, or one day of the bets (`opensWith`). */
export const MOVED: Readonly<Record<string, string>> = {
  weather: "bets",
  next: "bets",
  settled: "cover",
};

/** Links to a part of either page, from both. They keep the deployment that the address names. */
export const onMain = (hash = "") => `./${window.location.search}${hash}`;
export const onMore = (hash = "") => `more.html${window.location.search}${hash}`;

export const askLink = (figure: Figure, period: number) =>
  onMore(`#ask=${figure.series.id}/${period}`);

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
  // A link takes the focus by itself, and the keyboard has to reach it again later.
  if (target.tabIndex < 0) target.tabIndex = -1;
  target.focus({ preventScroll: true });
}

/** The part of this page that a clicked link names. */
function hashOf(clicked: EventTarget | null): string | undefined {
  const link = clicked instanceof Element ? clicked.closest<HTMLAnchorElement>("a[href]") : null;
  const [page] = window.location.href.split("#");
  return link?.hash && link.href === page + link.hash ? link.hash : undefined;
}

/**
 * Shows what the address or a clicked link names, opening the folds around it. An address that
 * names a part of the other page leads there. Returns the last question asked that way.
 */
export function useLinks(page: Page): Asked | undefined {
  const [asked, setAsked] = useState<Asked>();
  useEffect(() => {
    function follow(hash: string, scroll: boolean) {
      const question = askedIn(hash);
      if (question) setAsked(question);
      const account = linksAccount(hash);
      const name = question ? "try" : account ? accountPart(hash) : hash.slice(1);
      const moved = MOVED[name];
      const part = moved ?? name;
      const target = document.getElementById(part);
      if (!target) {
        // Replaced, so that "back" doesn't lead here again.
        if (part && ON_MORE.has(part) === (page === "main"))
          window.location.replace(page === "main" ? onMore(hash) : onMain(hash));
        return;
      }
      for (let e: HTMLElement | null = target; e; e = e.parentElement)
        if (e instanceof HTMLDetailsElement) e.open = true;
      if (question || account || moved || scroll) goTo(target);
    }
    const onHash = () => follow(window.location.hash, false);
    // A second click on a link doesn't change the address, but the visitor may have closed what it
    // opened.
    const onClick = (e: MouseEvent) => {
      const hash = opensElsewhere(e) ? undefined : hashOf(e.target);
      if (hash) follow(hash, false);
    };
    // The browser looks for the section before React has rendered it.
    follow(window.location.hash, true);
    window.addEventListener("hashchange", onHash);
    document.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("hashchange", onHash);
      document.removeEventListener("click", onClick);
    };
  }, [page]);
  return asked;
}
