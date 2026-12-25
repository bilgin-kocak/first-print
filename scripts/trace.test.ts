import { describe, expect, it } from "vitest";
import { trace } from "./trace";

describe("the trace of an error", () => {
  it("says where it and everything behind it comes from", () => {
    const cause = new TypeError("fetch failed");
    const text = trace(new Error("market #3: no answer", { cause }));
    const [first, second] = text.split("\ncaused by ");
    expect(first).toMatch(/^Error: market #3: no answer\n {4}at .*trace\.test\.ts/);
    expect(second).toMatch(/^TypeError: fetch failed\n {4}at .*trace\.test\.ts/);
  });

  it("shows each error of a group instead of the group", () => {
    const text = trace(new AggregateError([new Error("one"), new Error("two"), "three"], "group"));
    expect(text).toMatch(/^Error: one\n[^]*\nError: two\n[^]*\nthree$/);
    expect(text).not.toContain("group");
  });
});
