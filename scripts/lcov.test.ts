import { describe, expect, it } from "vitest";
import { neverRun, ownLines, readLcov } from "./lcov";

const report = `TN:
SF:/repo/examples/note/src/../../first_print.rs
FN:3,Policy
DA:1,0
DA:3,0
DA:4,2
end_of_record
SF:/repo/examples/swap/src/../../first_print.rs
DA:1,0
DA:3,7
DA:4,0
end_of_record
SF:packages/core/src/claim.ts
DA:12,1
end_of_record
`;

describe("the lcov report", () => {
  it("counts a file that two crates include once, with the line run if either ran it", () => {
    const files = readLcov(report, "/repo");
    expect([...files.keys()]).toEqual(["examples/first_print.rs", "packages/core/src/claim.ts"]);
    expect(neverRun(files.get("examples/first_print.rs")!)).toEqual([1]);
    expect(neverRun(files.get("packages/core/src/claim.ts")!)).toEqual([]);
  });

  it("leaves out the attributes that the SDK turns into code", () => {
    const lines = ownLines(
      readLcov(report, "/repo").get("examples/first_print.rs")!,
      "#[contracttype]\n\nfn a() {}\nfn b() {}\n",
    );
    expect([...lines.keys()]).toEqual([3, 4]);
  });

  it("refuses a report it can't read", () => {
    expect(() => readLcov("DA:1,2\n", "/repo")).toThrow(/not an lcov row/);
    expect(() => readLcov("SF:a.rs\nDA:one,2\n", "/repo")).toThrow(/not an lcov row/);
  });
});
