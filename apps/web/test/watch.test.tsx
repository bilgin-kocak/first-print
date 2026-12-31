import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import demo from "../../../docs/DEMO.md?raw";
import readme from "../../../README.md?raw";
import { Hero } from "../src/components/Hero";

const link = () => screen.getByRole("link", { name: /^Watch the demo/ });
const player = () => document.querySelector("video");
/** What the browser answers when the page starts the video. */
const play = vi.fn<() => Promise<void>>();

beforeEach(() => {
  play.mockReset().mockResolvedValue();
  // jsdom has the elements without their methods.
  HTMLMediaElement.prototype.play = play;
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event("close"));
    },
  });
  render(<Hero deployments={[]} />);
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
    render(<Hero deployments={[]} />);
    expect(player()).not.toBeNull();
  });

  it("shows a large button if the browser doesn't start it by itself", async () => {
    play.mockRejectedValueOnce(new DOMException("no click yet", "NotAllowedError"));
    fireEvent.click(link());
    fireEvent.click(await screen.findByRole("button", { name: "Play" }));
    expect(play).toHaveBeenCalledTimes(2);
    fireEvent.play(player()!);
    expect(screen.queryByRole("button", { name: "Play" })).toBeNull();
  });

  it("starts by itself after a click, without a button in the way", async () => {
    fireEvent.click(link());
    await Promise.resolve();
    expect(play).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Play" })).toBeNull();
  });

  it("is the one that the README and the demo document link to", () => {
    const { hash } = link() as HTMLAnchorElement;
    for (const text of [readme, demo])
      expect(text).toContain(`(https://bilgin-kocak.github.io/first-print/${hash})`);
  });
});
