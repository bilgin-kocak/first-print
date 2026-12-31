/** The button at the top of the page. */
import { cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Header } from "../src/components/Header";

afterEach(cleanup);

describe("Header", () => {
  /** Presses "Try it live", and says whether the browser would have followed the link as well. */
  function press() {
    const link = screen.getByRole("link", { name: "Try it live" });
    expect(link.getAttribute("href")).toBe("#bet");
    const click = createEvent.click(link);
    fireEvent(link, click);
    return !click.defaultPrevented;
  }

  it("starts the demo that the page opens with", () => {
    const demo = createRef<HTMLButtonElement>();
    const start = vi.fn();
    const page = (busy?: true) => (
      <>
        <Header demo={demo} />
        <button ref={demo} aria-disabled={busy} onClick={start} />
      </>
    );
    const { rerender } = render(page());
    expect([press(), start.mock.calls.length]).toEqual([false, 1]);
    // While it runs, the link only leads there.
    rerender(page(true));
    expect([press(), start.mock.calls.length]).toEqual([true, 1]);
  });

  it("leads to the demo if there is no button to press", () => {
    render(<Header demo={createRef<HTMLButtonElement>()} />);
    expect(press()).toBe(true);
  });

  it("leads back from the second page", () => {
    render(<Header page="more" />);
    expect(screen.getByRole("link", { name: "Main page" }).getAttribute("href")).toBe("./");
  });
});
