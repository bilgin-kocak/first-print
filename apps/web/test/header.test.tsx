/** The button at the top of both pages. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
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
});
