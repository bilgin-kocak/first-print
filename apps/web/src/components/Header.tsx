import { REPO_URL } from "../config";
import { onMain, onMore, type Page } from "../links";

/** `betting` says whether the first page has markets, and whether any of them still takes bets. */
export function Header({ page = "main", betting }: { page?: Page; betting?: "open" | "closed" }) {
  const main = page === "main";
  const parts: ReadonlyArray<[name: string, href: string]> = main
    ? [
        ["Our keys", "#keys"],
        ["Growth", "#timeline"],
        ["Who needs it", "#cases"],
        ...(betting
          ? [[betting === "open" ? "Bets" : "Markets", "#bets"] as [string, string]]
          : []),
        ["Developers", "#build"],
        ["Storms and jobs", onMore()],
      ]
    : [
        ["Storm aid", "#aid"],
        ["Cover", "#often"],
        ["Ask the oracle", "#try"],
        ["Attack it", "#attack"],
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
          <a className="button button-small" href={main ? "#bet" : onMain()}>
            {main ? "Try it live" : "Main page"}
          </a>
        </nav>
      </div>
    </header>
  );
}
