import { Keypair } from "@stellar/stellar-sdk";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Fold } from "../src/components/ui";
import { JOBS, STORM } from "../src/figures";
import { askLink, askedIn, useLinks } from "../src/links";
import { accountLink } from "../src/test-account";

const visited: string[] = [];

beforeEach(() => {
  visited.length = 0;
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
    visited.push(this.id);
  });
});

afterEach(() => {
  cleanup();
  window.location.hash = "";
  vi.restoreAllMocks();
});

function Page() {
  const asked = useLinks();
  return (
    <>
      <section id="try">{asked ? asked.figure.ask(asked.period) : "Nothing asked"}</section>
      <Fold id="rules" title="Rules" say="Six of them">
        <article id="court" />
      </Fold>
      <Fold id="feed" title="Feed" say="Every round" children={null} />
      <section id="bets" />
      <a href="#court">The case</a>
      <a href="#ask=US_PAYEMS_CHG/202506">Jobs</a>
    </>
  );
}

const isOpen = (id: string) => (document.getElementById(id) as HTMLDetailsElement).open;

describe("askedIn", () => {
  it("reads back what askLink wrote", () => {
    for (const [figure, period] of [
      [JOBS, 202506],
      [STORM, 2015220],
    ] as const) {
      expect(askedIn(askLink(figure, period))).toEqual({ figure, period });
    }
  });

  it("asks nothing for a section, or for a figure this page doesn't have", () => {
    for (const hash of ["", "#try", "#ask=", "#ask=UK_CPI/202506", "#ask=US_PAYEMS_CHG/June"])
      expect(askedIn(hash)).toBeUndefined();
  });
});

describe("useLinks", () => {
  it("leaves a click that opens the link elsewhere to the browser", () => {
    render(<Page />);
    for (const key of ["ctrlKey", "metaKey", "shiftKey", "altKey"])
      fireEvent.click(screen.getByText("Jobs"), { [key]: true });
    expect(screen.getByText("Nothing asked")).toBeTruthy();
    expect(visited).toEqual([]);
  });

  it("goes to the part of the page that the address names, and opens the fold it is in", () => {
    window.location.hash = "#court";
    render(<Page />);
    expect(visited).toEqual(["court"]);
    expect([isOpen("rules"), isOpen("feed")]).toEqual([true, false]);
  });

  it("stays where it is without a name, or with one that isn't on the page", () => {
    for (const hash of ["", "#no-such-section"]) {
      window.location.hash = hash;
      render(<Page />);
      expect(isOpen("rules")).toBe(false);
      cleanup();
    }
    expect(visited).toEqual([]);
  });

  it("opens the fold on every click, also when the address already names it", () => {
    render(<Page />);
    for (let i = 0; i < 2; i++) {
      fireEvent.click(screen.getByRole("link", { name: "The case" }));
      expect(isOpen("rules")).toBe(true);
      (document.getElementById("rules") as HTMLDetailsElement).open = false;
    }
  });

  it("takes a question from a link to the box that asks it", () => {
    render(<Page />);
    fireEvent.click(screen.getByRole("link", { name: "Jobs" }));
    expect(document.getElementById("try")!.textContent).toBe("Was US job growth in June 2025");
    expect(visited).toContain("try");
    expect(document.activeElement).toBe(document.getElementById("try"));
  });

  it("goes to the markets with a link to an account", () => {
    window.location.hash = new URL(accountLink(Keypair.random())).hash;
    render(<Page />);
    expect(visited).toEqual(["bets"]);
  });

  it("finds a part of the page by the name it had before", () => {
    render(<Page />);
    for (const old of ["#weather", "#next"]) {
      window.location.hash = old;
      fireEvent(window, new HashChangeEvent("hashchange"));
    }
    expect(visited).toEqual(["bets", "bets"]);
  });

  it("asks the question in the address the page was opened with", () => {
    window.location.hash = askLink(STORM, 2015220);
    render(<Page />);
    expect(document.getElementById("try")!.textContent).toBe(
      "Was Hurricane Patricia’s pressure at landfall",
    );
    expect(visited).toEqual(["try"]);
  });
});
