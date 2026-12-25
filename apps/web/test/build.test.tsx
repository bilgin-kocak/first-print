import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { wanted } from "../src/App";
import { Build } from "../src/components/Build";
import { DEPLOYMENTS, type Deployment } from "../src/data";
import { NOTE_COUPON, askCommand } from "../src/snippets";
import { live } from "./live";

const root = join(import.meta.dirname, "../../..");

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Build", () => {
  it("shows the code of the tested example contract, as the README does", () => {
    render(<Build deployment={live} />);
    expect(NOTE_COUPON).toContain(".resolve(&gdp, &t.period, &t.policy)");
    expect(readFileSync(join(root, "README.md"), "utf8")).toContain(NOTE_COUPON);
    expect(screen.getByRole("region", { name: "Rust source" }).textContent).toBe(`${NOTE_COUPON}\n`);
  });

  it("gives a command that asks the live oracle without a key, and copies it", async () => {
    const writeText = vi.fn(async (_text: string) => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    render(<Build deployment={live} />);
    const command = askCommand(live)!;
    expect(command).toContain("--send=no");
    expect(command).toContain(`--id ${live.contracts!.oracle!.id}`);
    expect(command).toContain("--period 20263");
    expect(screen.getByLabelText("Ask the live oracle from a terminal").textContent).toBe(command);
    fireEvent.click(screen.getByRole("button", { name: "Copy command" }));
    await screen.findByRole("button", { name: "Copied" });
    expect(writeText).toHaveBeenCalledWith(command);
  });

  it("doesn't call the oracle of a demo run live", () => {
    render(<Build deployment={{ ...live, kind: "demo" }} />);
    expect(screen.getByLabelText("Ask the oracle from a terminal")).toBeTruthy();
    expect(screen.queryByText(/live/)).toBeNull();
  });

  it("offers no command for a build without a testnet oracle", () => {
    expect(askCommand(undefined)).toBeUndefined();
    expect(askCommand({ ...live, network: "local" } as Deployment)).toBeUndefined();
    render(<Build />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("?deployment=", () => {
  it("narrows the page to one file and ignores a name it doesn't know", () => {
    expect(wanted(DEPLOYMENTS, "?deployment=testnet.json").map((d) => d.file)).toEqual(["testnet.json"]);
    expect(wanted(DEPLOYMENTS, "?deployment=nope.json")).toBe(DEPLOYMENTS);
    expect(wanted(DEPLOYMENTS, "")).toBe(DEPLOYMENTS);
  });
});
