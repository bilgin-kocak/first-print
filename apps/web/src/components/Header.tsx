import { REPO_URL } from "../config";

export function Header({ weather, betting }: { weather?: boolean; betting?: "open" | "closed" }) {
  return (
    <header className="top" id="top">
      <div className="wrap topbar">
        <a className="brand" href="#top">
          <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" width={32} height={32} />
          First Print
        </a>
        <nav aria-label="Sections">
          {weather && (
            <a className="wide-only" href="#weather">
              Weather
            </a>
          )}
          <a className="wide-only" href="#timeline">
            Growth
          </a>
          {betting && (
            <a className="wide-only" href="#next">
              {betting === "open" ? "Next figures" : "Markets"}
            </a>
          )}
          <a className="wide-only" href="#cases">
            Who needs it
          </a>
          <a className="wide-only" href="#build">
            Developers
          </a>
          <a href={REPO_URL}>GitHub</a>
          <a className="button button-small" href="#try">
            Try it live
          </a>
        </nav>
      </div>
    </header>
  );
}
