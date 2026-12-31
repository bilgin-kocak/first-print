import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Build } from "../src/components/Build";
import { DEPLOYMENTS } from "../src/data";
import { wanted } from "../src/shown";
import { AID_RULE, askCommand, feedCommand } from "../src/snippets";
import { live } from "./live";

const root = join(import.meta.dirname, "../../..");

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Build", () => {
  it("shows the code of the tested example contract, as the README does", () => {
    render(<Build deployment={live} />);
    expect(AID_RULE).toContain(".resolve(&t.series, &t.period, &on)");
    expect(readFileSync(join(root, "README.md"), "utf8")).toContain(AID_RULE);
    expect(screen.getByRole("region", { name: "Rust source" }).textContent).toBe(`${AID_RULE}\n`);
  });

  it("gives a command that asks the live oracle without a key, and copies it", async () => {
    const writeText = vi.fn(async (_text: string) => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    render(<Build deployment={live} />);
    const command = askCommand(live)!;
    expect(command).toContain("--send=no");
    expect(command).toContain(`--id ${live.contracts.oracle.id}`);
    expect(command).toContain("--period 20263");
    expect(screen.getByLabelText("Ask the live oracle from a terminal").textContent).toBe(command);
    // What the Stellar CLI prints for it.
    expect(document.querySelector(".terminal-answer")!.textContent).toBe(
      'It answers {"Ready":["34","ADV",1793277000]}: 3.4%, written without the point, the advance estimate, and when it came out, in Unix seconds. 20263 is Q3 2026.',
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Copy command: Ask the live oracle from a terminal" }),
    );
    await screen.findByRole("button", { name: "Copied: Ask the live oracle from a terminal" });
    expect(writeText).toHaveBeenCalledWith(command);
  });

  it("says what the oracle has and which of it has a government hash, and gives both addresses", async () => {
    const writeText = vi.fn(async (_text: string) => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const today = DEPLOYMENTS.find((d) => d.kind === "live")!;
    const { container, rerender } = render(<Build deployment={today} />);
    expect(container.textContent).toContain(
      "The live oracle has US growth and US inflation, checked against the government’s hashes. It also has US jobs, hurricanes at landfall, and the daily high in New York, Paris, and Houston. Those are attested-only",
    );
    for (const name of ["oracle", "witness"] as const) {
      const { id } = today.contracts[name]!;
      const said = `The live ${name}`;
      expect(screen.getByRole("link", { name: said }).getAttribute("href")).toContain(id);
      fireEvent.click(screen.getByRole("button", { name: `Copy its address: ${said}` }));
      await screen.findByRole("button", { name: `Copied: ${said}` });
      expect(writeText).toHaveBeenLastCalledWith(id);
    }

    const { witness: _, ...contracts } = today.contracts;
    const only = (series: RegExp) => ({
      ...today,
      contracts,
      vintages: today.vintages.filter((v) => series.test(v.series)),
    });
    rerender(<Build deployment={only(/GDP|NYC/)} />);
    expect(container.textContent).toContain(
      "The live oracle has US growth, checked against the government’s hashes. It also has the daily high in New York.",
    );
    expect(screen.queryByText(/GitHub has signed/)).toBeNull();
    rerender(<Build deployment={only(/NYC/)} />);
    expect(container.textContent).toContain("The live oracle has the daily high in New York.");
    expect(document.querySelector(".terminal-answer")).toBeNull();
  });

  it("says what is missing before anybody can rely on it", () => {
    render(<Build deployment={live} />);
    expect(
      screen.getByText(/one developer holds its keys, nobody outside has audited it, and no/),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Before you rely on it" }).getAttribute("href")).toBe(
      "#limits",
    );
  });

  it("links the other project that asks the oracle, as the README does", () => {
    render(<Build deployment={live} />);
    const said = screen.getByText(/pays for a figure that an AI agent bought/);
    const links = within(said)
      .getAllByRole("link")
      .map((a) => a.getAttribute("href")!);
    expect(links).toHaveLength(4);
    const readme = readFileSync(join(root, "README.md"), "utf8");
    for (const href of links) expect(readme).toContain(`](${href})`);
  });

  it("shows the feed to whoever has a contract that already reads prices", () => {
    render(<Build deployment={live} />);
    const command = screen.getByLabelText("Ask the live feed for the second estimate").textContent;
    expect(command).toBe(
      [
        "stellar contract invoke --network testnet --send=no \\",
        `  --id ${live.contracts.feed!.id} \\`,
        `  --source-account ${live.accounts.admin} \\`,
        `  -- lastprice --asset '{"Other":"20263_SECOND"}'`,
      ].join("\n"),
    );
    // The examples give the same command.
    expect(readFileSync(join(root, "docs/EXAMPLES.md"), "utf8")).toContain(command);
    expect(screen.getByRole("link", { name: "another author’s market" }).getAttribute("href")).toBe(
      "more.html#outside",
    );
  });

  it("doesn't mention a feed that the deployment hasn't got", () => {
    const { feed: _, ...contracts } = live.contracts;
    render(<Build deployment={{ ...live, contracts }} />);
    expect(screen.queryByText("Your contract already reads prices?")).toBeNull();
    expect(screen.getByLabelText("Ask the live oracle from a terminal")).toBeTruthy();
  });

  it("doesn't call the oracle of a demo run live", () => {
    render(<Build deployment={{ ...live, kind: "demo" }} />);
    expect(screen.getByLabelText("Ask the oracle from a terminal")).toBeTruthy();
    expect(screen.queryByText(/live/)).toBeNull();
  });

  it("offers no command for a build without a testnet oracle", () => {
    expect(askCommand(undefined)).toBeUndefined();
    expect(askCommand({ ...live, network: "local" })).toBeUndefined();
    expect(feedCommand({ ...live, network: "local" })).toBeUndefined();
    render(<Build />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("?deployment=", () => {
  it("narrows the page to one file and ignores a name it doesn't know", () => {
    expect(wanted(DEPLOYMENTS, "?deployment=testnet.json").map((d) => d.file)).toEqual([
      "testnet.json",
    ]);
    expect(wanted(DEPLOYMENTS, "?deployment=nope.json")).toBe(DEPLOYMENTS);
    expect(wanted(DEPLOYMENTS, "")).toBe(DEPLOYMENTS);
  });
});
