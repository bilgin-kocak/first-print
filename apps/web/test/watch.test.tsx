import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import demo from "../../../docs/DEMO.md?raw";
import readme from "../../../README.md?raw";
import { Hero } from "../src/components/Hero";

const link = () => screen.getByRole("link", { name: /^Watch the demo/ });
const player = () => document.querySelector("video");

beforeEach(() => {
  // jsdom has the element without its methods.
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event("close"));
    },
  });
  render(<Hero />);
});
afterEach(() => {
  cleanup();
  window.location.hash = "";
});

describe("demo video", () => {
  it("loads nothing until someone wants to watch, and stops once it is closed", () => {
    expect(player()).toBeNull();
    fireEvent.click(link());
    expect(screen.getByRole("dialog", { name: "Demo video" })).toBeTruthy();
    expect(new URL(player()!.src).pathname).toMatch(/\/first-print\.mp4$/);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(player()).toBeNull();
    fireEvent.click(link());
    expect(player()).not.toBeNull();
  });

  it("closes on a click beside the player, but not on one inside it", () => {
    fireEvent.click(link());
    const dialog = screen.getByRole("dialog");
    fireEvent.click(dialog.querySelector(".film-links")!);
    expect(player()).not.toBeNull();
    fireEvent.click(dialog);
    expect(player()).toBeNull();
  });

  it("plays at once on a page that is opened with its address, as in another tab", () => {
    let followed = false;
    // jsdom can't follow the link, so the click ends here.
    const end = (e: Event) => {
      followed = !e.defaultPrevented;
      e.preventDefault();
    };
    window.addEventListener("click", end, { once: true });
    fireEvent.click(link(), { ctrlKey: true });
    expect(followed).toBe(true);
    expect(player()).toBeNull();
    const { hash } = link() as HTMLAnchorElement;
    cleanup();
    window.location.hash = hash;
    render(<Hero />);
    expect(player()).not.toBeNull();
  });

  it("is the one that the README and the demo document link to", () => {
    const { hash } = link() as HTMLAnchorElement;
    for (const text of [readme, demo])
      expect(text).toContain(`(https://bilgin-kocak.github.io/first-print/${hash})`);
  });
});
