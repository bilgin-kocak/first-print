import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import demo from "../../../docs/DEMO.md?raw";
import readme from "../../../README.md?raw";
import { Hero } from "../src/components/Hero";
import { VIDEO_ID, VIDEO_URL } from "../src/config";

const link = () => screen.getByRole("link", { name: /^Watch the demo/ });
const player = () => document.querySelector("iframe");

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
  render(<Hero deployments={[]} />);
});
afterEach(cleanup);

describe("demo video", () => {
  it("asks YouTube for nothing until someone wants to watch, and for nothing more once it is closed", () => {
    expect(player()).toBeNull();
    fireEvent.click(link());
    expect(screen.getByRole("dialog", { name: "Demo video" })).toBeTruthy();
    expect(new URL(player()!.src).pathname).toBe(`/embed/${VIDEO_ID}`);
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

  it("is a plain link to YouTube for a click that opens it elsewhere", () => {
    expect(link().getAttribute("href")).toBe(VIDEO_URL);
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
  });

  it("is the one that the README and the demo document link to", () => {
    for (const text of [readme, demo]) {
      const links = text.match(/https:\/\/(?:youtu\.be|www\.youtube[\w.-]*)\/[\w=?/-]+/g) ?? [];
      expect(new Set(links)).toEqual(new Set([VIDEO_URL]));
    }
  });
});
