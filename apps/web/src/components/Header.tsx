import { REPO_URL } from "../config";

export function Header() {
  return (
    <header className="top" id="top">
      <div className="wrap topbar">
        <a className="brand" href="#top">
          <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" width={32} height={32} />
          First Print
        </a>
        <nav aria-label="Sections">
          <a className="wide-only" href="#try">
            Try it
          </a>
          <a className="wide-only" href="#revision">
            Why
          </a>
          <a className="wide-only" href="#timeline">
            Proof
          </a>
          <a className="wide-only" href="#build">
            Developers
          </a>
          <a className="wide-only" href="#markets">
            Markets
          </a>
          <a href={REPO_URL}>GitHub</a>
          <a className="button button-small" href="#open">
            Open a market
          </a>
        </nav>
      </div>
    </header>
  );
}
