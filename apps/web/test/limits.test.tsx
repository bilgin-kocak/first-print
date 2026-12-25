import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Limits, postingLag } from "../src/components/Limits";
import { POSTINGS } from "../src/data";
import { live } from "./live";

afterEach(cleanup);

const answer = (question: string) => screen.getByText(question).nextElementSibling!.textContent;

describe("Limits", () => {
  it("says what stands between this version and real money", () => {
    render(<Limits deployment={live} />);
    expect(answer("Can I use it with real money?")).toMatch(
      /^Not yet\. .*no outside audit.*holds every key/,
    );
    expect(answer("Can you change the contracts, or a figure?")).toContain(
      "None of our contracts has an upgrade function",
    );
  });

  it("measures how late Commerce has been from every posting in the repo", () => {
    expect(postingLag().count).toBe(POSTINGS.length);
    render(<Limits deployment={live} />);
    expect(answer("What if Commerce posts late, or stops?")).toContain(
      "Up to Nov 25, 2026, Commerce’s 15 hashes came 0.5 to 28.5 hours after the release",
    );
  });

  it("takes the challenge window and the bond from the deployment", () => {
    render(<Limits deployment={live} />);
    expect(answer("Who can stop a wrong figure?")).toContain(
      "for 60 minutes, with a bond of 10 XLM",
    );
    cleanup();
    const oracle = { ...live.contracts.oracle, challenge_window: 300, bond_amount: "20000000" };
    render(<Limits deployment={{ ...live, contracts: { ...live.contracts, oracle } }} />);
    expect(answer("Who can stop a wrong figure?")).toContain("for 5 minutes, with a bond of 2 XLM");
  });

  it("isn't shown without a deployment", () => {
    const { container } = render(<Limits />);
    expect(container.innerHTML).toBe("");
  });
});
