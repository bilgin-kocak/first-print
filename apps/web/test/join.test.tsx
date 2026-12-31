/** Another GitHub account confirms our numbers: the way in on the page, and who has done it. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConfirmationRecord } from "@first-print/chain/records";
import { CONFIRM_PATH, confirmFile } from "@first-print/core";
import { Join } from "../src/components/Join";
import { joinNetwork, newFileUrl, repositoryIn, type JoinNetwork } from "../src/join";
import { deploymentOf } from "./builders";

const WITNESS = {
  id: "CWITNESS",
  deploy_tx: "w",
  workflow: `our-account/first-print/.github/workflows/witness.yml@${"0123456789".repeat(4)}`,
  owner: "7",
};
const run = (repository: string, id: number, figures: number): ConfirmationRecord => ({
  repository,
  run: String(id),
  figures,
  at: `2026-12-${20 + id}T10:00:00Z`,
  tx: `tx-${id}`,
});
const OURS = [run("our-account/first-print", 1, 50), run("our-account/first-print", 2, 6)];
const deployment = deploymentOf({ contracts: { witness: WITNESS }, confirmations: OURS });

function show(over: Partial<JoinNetwork> = {}) {
  const network: JoinNetwork = { branch: async () => "main", news: async () => [], ...over };
  render(<Join deployment={deployment} network={network} />);
}
const type = (value: string) =>
  fireEvent.change(screen.getByLabelText("Your repository on GitHub"), { target: { value } });
const press = () =>
  fireEvent.click(screen.getByRole("button", { name: "Open GitHub with the file" }));
const listed = () =>
  within(screen.getByRole("list"))
    .getAllByRole("listitem")
    .map((li) => li.textContent.replaceAll("\u00a0", " "));

const opened = vi.fn();
beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("open", opened);
});
afterEach(() => {
  cleanup();
  opened.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("repositoryIn", () => {
  it("finds the repository in a name or an address", () => {
    for (const text of [
      "some-body/my.repo_1",
      "  some-body/my.repo_1 ",
      "github.com/some-body/my.repo_1",
      "https://github.com/some-body/my.repo_1.git",
      "https://www.github.com/some-body/my.repo_1/tree/main/src?tab=1#top",
    ])
      expect(repositoryIn(text), text).toBe("some-body/my.repo_1");
  });

  it("finds none where there is none", () => {
    for (const text of [
      "",
      "somebody",
      "somebody/",
      "/repo",
      "-a/repo",
      "a--b/repo",
      `${"a".repeat(40)}/repo`,
      "a/..",
      "a b/repo",
      "https://gitlab.com/somebody/repo",
    ])
      expect(repositoryIn(text), text).toBeUndefined();
  });
});

describe("newFileUrl", () => {
  it("fills in the file's name and the whole of its text", () => {
    const url = new URL(newFileUrl("somebody/repo", "release/1 x", WITNESS));
    expect(url.origin + url.pathname).toBe("https://github.com/somebody/repo/new/release/1%20x");
    expect(url.searchParams.get("filename")).toBe(CONFIRM_PATH);
    expect(url.searchParams.get("value")).toBe(confirmFile(WITNESS));
  });
});

describe("joinNetwork", () => {
  const answers = (status: number, body: unknown = {}) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(body), { status })),
    );

  it("asks GitHub which branch the repository opens with", async () => {
    answers(200, { default_branch: "trunk" });
    expect(await joinNetwork.branch("somebody/repo")).toBe("trunk");
    expect(fetch).toHaveBeenCalledWith("https://api.github.com/repos/somebody/repo");
  });

  it("knows a repository that isn't there from an answer that GitHub refuses", async () => {
    answers(404);
    expect(await joinNetwork.branch("somebody/none")).toBeUndefined();
    answers(403);
    expect(await joinNetwork.branch("somebody/repo")).toBe("main");
  });
});

describe("Join", () => {
  it("opens GitHub on the branch that the repository has", async () => {
    const branch = vi.fn(async () => "trunk");
    show({ branch });
    type("https://github.com/somebody/repo");
    await waitFor(() => expect(branch).toHaveBeenCalledWith("somebody/repo"));
    await waitFor(() => {
      press();
      expect(opened).toHaveBeenLastCalledWith(
        newFileUrl("somebody/repo", "trunk", WITNESS),
        "_blank",
        "noopener,noreferrer",
      );
    });
    expect(
      screen.getByText(/^Commit the file there\. The run takes about two minutes/),
    ).toBeTruthy();
  });

  it("has the file on the clipboard too, in case GitHub opens an empty one", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    show();
    type("somebody/repo");
    press();
    expect(writeText).toHaveBeenCalledWith(confirmFile(WITNESS));
    expect(await screen.findByText(/paste: the file is on your clipboard\.$/)).toBeTruthy();
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it("doesn't wait for GitHub's answer, and doesn't need it", async () => {
    show({ branch: async () => Promise.reject(new Error("offline")) });
    type("somebody/repo");
    press();
    expect(opened).toHaveBeenLastCalledWith(
      newFileUrl("somebody/repo", "main", WITNESS),
      "_blank",
      "noopener,noreferrer",
    );
  });

  it("asks for another press if the branch turns out to be another than the one opened", async () => {
    show({ branch: async () => "trunk" });
    type("somebody/repo");
    press();
    expect(opened).toHaveBeenLastCalledWith(
      newFileUrl("somebody/repo", "main", WITNESS),
      "_blank",
      "noopener,noreferrer",
    );
    await screen.findByText("Its default branch is trunk, not main. Press the button once more.");
    press();
    expect(opened).toHaveBeenLastCalledWith(
      newFileUrl("somebody/repo", "trunk", WITNESS),
      "_blank",
      "noopener,noreferrer",
    );
    expect(await screen.findByText(/^Commit the file there\./)).toBeTruthy();
  });

  it("asks once for what is typed in one go", async () => {
    const branch = vi.fn(async () => "main");
    show({ branch });
    for (const text of ["somebody/r", "somebody/re", "somebody/repo"]) type(text);
    await waitFor(() => expect(branch).toHaveBeenCalled());
    expect(branch.mock.calls).toEqual([["somebody/repo"]]);
  });

  it("says what is wrong with a name, and opens nothing for none", async () => {
    show({ branch: async (r) => (r === "somebody/none" ? undefined : "main") });
    type("somebody");
    press();
    expect(opened).not.toHaveBeenCalled();
    expect(screen.getByText("Write it as account/repository.")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText("Your repository on GitHub"));
    type("somebody/none");
    expect(await screen.findByText("GitHub shows no public repository of that name.")).toBeTruthy();
    type("Our-Account/other");
    expect(await screen.findByText(/^That is our own account\./)).toBeTruthy();
  });

  it("lists who has confirmed the numbers, and finds those that came since", async () => {
    const news = vi.fn(async () => [run("friend/reads", 5, 56)]);
    show({ news });
    expect(listed()).toEqual([
      "our-account, our own account56 numbers, the last on Dec 22, 2026Its run on GitHubOn the ledger",
      "Nobody else yet.",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Look for new ones" }));
    await waitFor(() => expect(listed()).toHaveLength(2));
    expect(await screen.findByText("friend")).toBeTruthy();
    expect(news).toHaveBeenCalledWith(deployment);
    expect(listed()[1]).toBe(
      "friend56 numbers, the last on Dec 25, 2026Its run on GitHubOn the ledger",
    );
    const links = within(screen.getByRole("list")).getAllByRole("link");
    expect(links.at(-2)!.getAttribute("href")).toBe(
      "https://github.com/friend/reads/actions/runs/5",
    );
    // A second look doesn't count anybody twice.
    fireEvent.click(await screen.findByRole("button", { name: "Look for new ones" }));
    await waitFor(() => expect(news).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/^This is everybody/)).toBeTruthy();
    expect(listed()[1]).toContain("56 numbers");
  });

  it("says so when the network doesn't answer", async () => {
    show({ news: async () => Promise.reject(new Error("offline")) });
    fireEvent.click(screen.getByRole("button", { name: "Look for new ones" }));
    expect(await screen.findByText("The network didn’t answer. Try again.")).toBeTruthy();
    expect(listed()).toHaveLength(2);
  });

  it("isn't there without a witness", () => {
    const { container } = render(<Join deployment={deploymentOf()} />);
    expect(container.innerHTML).toBe("");
  });
});
