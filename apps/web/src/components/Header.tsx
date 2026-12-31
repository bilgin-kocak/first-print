import type { RefObject } from "react";
import { REPO_URL } from "../config";
import { onMain, onMore, type Page } from "../links";

/**
 * `betting` says whether the second page has markets, and whether any of them still takes bets.
 * `demo` is the button of the demo that the page opens with, which the one here presses.
 */
export function Header({
  page = "main",
  betting,
  demo,
}: {
  page?: Page;
  betting?: "open" | "closed";
  demo?: RefObject<HTMLButtonElement | null>;
}) {
  const main = page === "main";
  const parts: ReadonlyArray<[name: string, href: string]> = main
    ? [
        ["Who needs it", "#cases"],
        ["Rob it", "#keys"],
        ["US growth", "#timeline"],
        ["Developers", "#build"],
        ["More to try", onMore()],
      ]
    : [
        ["Storm aid", "#aid"],
        ...(betting
          ? [[betting === "open" ? "Bets" : "Markets", "#bets"] as [string, string]]
          : []),
        ["Cover", "#often"],
        ["Ask the oracle", "#try"],
        ["Attack it", "#attack"],
        ["Cases", "#stories"],
      ];
  return (
    <header className="top" id="top">
      <div className="wrap topbar">
        <a className="brand" href={main ? "#top" : onMain()}>
          <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" width={32} height={32} />
          First Print
        </a>
        <nav aria-label="Sections">
          {parts.map(([name, href]) => (
            <a key={name} className="wide-only" href={href}>
              {name}
            </a>
          ))}
          <a href={REPO_URL} target="_blank" rel="noreferrer">
            GitHub
          </a>
          <a
            className="button button-small"
            href={main ? "#bet" : onMain()}
            onClick={(e) => {
              const button = demo?.current;
              if (!button || button.getAttribute("aria-disabled")) return;
              e.preventDefault();
              button.click();
            }}
          >
            {main ? "Try it live" : "Main page"}
          </a>
        </nav>
      </div>
    </header>
  );
}
