import { Keypair } from "@stellar/stellar-sdk";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Fold } from "../src/components/ui";
import { JOBS, STORM } from "../src/figures";
import { askLink, askedIn, useLinks, type Page } from "../src/links";
import { accountLink } from "../src/test-account";

const visited: string[] = [];
/** The part of an address that names a part of its page. */
const hashOf = (link: string) => new URL(link, window.location.href).hash;

beforeEach(() => {
  visited.length = 0;
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
    visited.push(this.id);
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = "";
  vi.restoreAllMocks();
});

/** Parts of both pages at once, so that a link stays here unless a test leaves one out. */
function Parts({ page = "main" }: { page?: Page }) {
  const asked = useLinks(page);
  return (
    <>
      <section id="try">{asked ? asked.figure.ask(asked.period) : "Nothing asked"}</section>
      <Fold id="rules" title="Rules" say="Six of them">
        <article id="court" />
      </Fold>
      <Fold id="feed" title="Feed" say="Every round" children={null} />
      <section id="bets" />
      <a href="#court" id="case">
        The case
      </a>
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
      expect(askedIn(hashOf(askLink(figure, period)))).toEqual({ figure, period });
    }
  });

  it("asks nothing for a section, or for a figure this page doesn't have", () => {
    for (const hash of ["", "#try", "#ask=", "#ask=UK_CPI/202506", "#ask=US_PAYEMS_CHG/June"])
      expect(askedIn(hash)).toBeUndefined();
  });
});

describe("useLinks", () => {
  it("leaves a click that opens the link elsewhere to the browser", () => {
    render(<Parts />);
    for (const key of ["ctrlKey", "metaKey", "shiftKey", "altKey"])
      fireEvent.click(screen.getByText("Jobs"), { [key]: true });
    expect(screen.getByText("Nothing asked")).toBeTruthy();
    expect(visited).toEqual([]);
  });

  it("goes to the part of the page that the address names, and opens the fold it is in", () => {
    window.location.hash = "#court";
    render(<Parts />);
    expect(visited).toEqual(["court"]);
    expect([isOpen("rules"), isOpen("feed")]).toEqual([true, false]);
  });

  it("gives the focus to the part it goes to, and keeps a link there in the keyboard's order", () => {
    for (const [hash, tabIndex] of [
      ["#bets", -1],
      ["#case", 0],
    ] as const) {
      window.location.hash = hash;
      render(<Parts />);
      const part = document.getElementById(hash.slice(1))!;
      expect(document.activeElement).toBe(part);
      expect(part.tabIndex).toBe(tabIndex);
      cleanup();
    }
  });

  it("stays where it is without a name, or with one that isn't on the page", () => {
    for (const hash of ["", "#no-such-section"]) {
      window.location.hash = hash;
      render(<Parts />);
      expect(isOpen("rules")).toBe(false);
      cleanup();
    }
    expect(visited).toEqual([]);
  });

  it("opens the fold on every click, also when the address already names it", () => {
    render(<Parts />);
    for (let i = 0; i < 2; i++) {
      fireEvent.click(screen.getByRole("link", { name: "The case" }));
      expect(isOpen("rules")).toBe(true);
      (document.getElementById("rules") as HTMLDetailsElement).open = false;
    }
  });

  it("takes a question from a link to the box that asks it", () => {
    render(<Parts />);
    fireEvent.click(screen.getByRole("link", { name: "Jobs" }));
    expect(document.getElementById("try")!.textContent).toBe("Was US job growth in June 2025");
    expect(visited).toContain("try");
    expect(document.activeElement).toBe(document.getElementById("try"));
  });

  it("goes to the markets with a link to an account", () => {
    window.location.hash = new URL(accountLink(Keypair.random())).hash;
    render(<Parts />);
    expect(visited).toEqual(["bets"]);
  });

  it("finds a part of the page by the name it had before", () => {
    render(<Parts />);
    for (const old of ["#weather", "#next"]) {
      window.location.hash = old;
      fireEvent(window, new HashChangeEvent("hashchange"));
    }
    expect(visited).toEqual(["bets", "bets"]);
  });

  it("asks the question in the address the page was opened with", () => {
    window.location.hash = hashOf(askLink(STORM, 2015220));
    render(<Parts />);
    expect(document.getElementById("try")!.textContent).toBe(
      "Was Hurricane Patricia’s pressure at landfall",
    );
    expect(visited).toEqual(["try"]);
  });

  describe("on the page that doesn't have the part", () => {
    /** Follows `hash` on a page with nothing on it, and says where that led. */
    function leaves(page: Page, hash: string, search = ""): string | undefined {
      const replace = vi.fn<(to: string) => void>();
      const at = new URL(`https://example.test/first-print/${search}${hash}`);
      vi.stubGlobal("location", { ...window.location, href: at.href, hash, search, replace });
      const Empty = () => {
        useLinks(page);
        return <main />;
      };
      render(<Empty />);
      cleanup();
      vi.unstubAllGlobals();
      expect(replace.mock.calls.length).toBeLessThan(2);
      return replace.mock.calls[0]?.[0];
    }

    it("leads to the other one, and keeps the deployment that the address names", () => {
      expect(leaves("main", "#aid")).toBe("more.html#aid");
      expect(leaves("more", "#settled")).toBe("./#settled");
      expect(leaves("more", "#ask=US_PAYEMS_CHG/202506")).toBe("./#ask=US_PAYEMS_CHG/202506");
      expect(leaves("more", "#keys")).toBe("./#keys");
      expect(leaves("more", "#timeline", "?deployment=testnet.json")).toBe(
        "./?deployment=testnet.json#timeline",
      );
      expect(leaves("main", "#court")).toBe("more.html#court");
      for (const old of ["#weather", "#bets", "#account=S123"])
        expect(leaves("more", old)).toBe(`./${old}`);
      const cover = hashOf(accountLink(Keypair.random(), "cover-next"));
      expect(leaves("more", cover)).toBe(`./${cover}`);
    });

    it("stays when neither has it, and never goes back and forth", () => {
      expect(leaves("main", "#no-such-part")).toBeUndefined();
      expect(leaves("main", "")).toBeUndefined();
      expect(leaves("more", "")).toBeUndefined();
      for (const hash of ["#aid", "#try", "#keys", "#bets", "#records", "#no-such-part"]) {
        const [away, back] = [leaves("main", hash), leaves("more", hash)];
        expect([away, back].filter(Boolean).length, hash).toBeLessThan(2);
      }
    });
  });
});
