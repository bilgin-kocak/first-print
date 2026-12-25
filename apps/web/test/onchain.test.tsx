import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { OnChain } from "../src/components/OnChain";
import { DEPLOYMENTS } from "../src/data";

afterEach(cleanup);

const demo = DEPLOYMENTS.find((d) => d.kind === "demo")!;

describe("OnChain", () => {
  it("links every step of the demo run to its transaction, and calls a refused one failed", () => {
    render(<OnChain deployments={DEPLOYMENTS} />);
    const steps = within(screen.getByRole("region", { name: "Demo run steps", hidden: true }));
    const hashes = (name: string) =>
      steps
        .getAllByRole("link", { name, hidden: true })
        .map((a) => a.getAttribute("href")!.split("/").pop());
    const refused = demo.txs!.filter((t) => t.refused).map((t) => t.hash);
    expect(refused).toHaveLength(4);
    expect(hashes("Failed transaction")).toEqual(refused);
    expect(hashes("Transaction")).toEqual(
      demo.demo_steps!.flatMap((s) => (s.tx && !refused.includes(s.tx) ? [s.tx] : [])),
    );
  });
});
