/** The button at the top of both pages. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Header } from "../src/components/Header";

afterEach(cleanup);

describe("Header", () => {
  it.each([
    ["main", "Try it live", "#bet"],
    ["more", "Main page", "./"],
  ] as const)("on the %s page has the button “%s”, which leads to %s", (page, name, href) => {
    render(<Header page={page} />);
    expect(screen.getByRole("link", { name }).getAttribute("href")).toBe(href);
  });

  it("points at the button that starts the demo, and starts nothing by itself", () => {
    const [animate, start] = [vi.fn(), vi.fn()];
    render(
      <>
        <Header />
        <div id="bet">
          <button className="button" onClick={start} />
        </div>
      </>,
    );
    Object.assign(screen.getByRole("button"), { animate });
    const link = screen.getByRole("link", { name: "Try it live" });
    expect(fireEvent.click(link)).toBe(false);
    expect(animate).toHaveBeenCalledOnce();
    fireEvent.click(link, { ctrlKey: true });
    expect(animate).toHaveBeenCalledOnce();
    expect(start).not.toHaveBeenCalled();
  });
});
