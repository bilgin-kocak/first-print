import { REPO_URL } from "../config";

export function Header({ betting }: { betting?: "open" | "closed" }) {
  return (
    <header className="top" id="top">
      <div className="wrap topbar">
        <a className="brand" href="#top">
          <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" width={32} height={32} />
          First Print
        </a>
        <nav aria-label="Sections">
          <a className="wide-only" href="#often">
            Cover
          </a>
          {betting && (
            <a className="wide-only" href="#next">
              {betting === "open" ? "Open markets" : "Markets"}
            </a>
          )}
          <a className="wide-only" href="#cases">
            Who needs it
          </a>
          <a className="wide-only" href="#timeline">
            Proof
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
