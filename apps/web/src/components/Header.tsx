import type { MouseEvent } from "react";
import { REPO_URL } from "../config";
import { onMain, onMore, opensElsewhere, type Page } from "../links";
import { follow } from "./RunSteps";

/** Shows the button that starts the demo, and points at it: at the top of the page it is near. */
function pointAtDemo(e: MouseEvent) {
  const button = document.querySelector("#bet .button");
  if (!button || opensElsewhere(e)) return;
  e.preventDefault();
  follow(button, document.querySelector("#bet .demo-stage"));
  button.animate(
    [{ boxShadow: "0 0 0 4px #f2b233" }, { boxShadow: "0 0 0 16px rgb(242 178 51 / 0)" }],
    { duration: 900, iterations: 3 },
  );
}

/** `betting` says whether the first page has markets, and whether any of them still takes bets. */
export function Header({ page = "main", betting }: { page?: Page; betting?: "open" | "closed" }) {
  const main = page === "main";
  const parts: ReadonlyArray<[name: string, href: string]> = main
    ? [
        ["Ask the oracle", "#try"],
        ...(betting
          ? [[betting === "open" ? "Bets" : "Markets", "#bets"] as [string, string]]
          : []),
        ["Rob it", "#keys"],
        ["Who needs it", "#cases"],
        ["Proof", "#timeline"],
        ["Developers", "#build"],
        ["More to try", onMore()],
      ]
    : [
        ["Storm aid", "#aid"],
        ["A Paris evening", "#paris"],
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
            onClick={main ? pointAtDemo : undefined}
          >
            {main ? "Try it live" : "Main page"}
          </a>
        </nav>
      </div>
    </header>
  );
}
