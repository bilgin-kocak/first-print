import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VintageInput } from "@first-print/bindings/oracle";
import { hexToBytes, sha256, utf8 } from "@first-print/core";
import vector from "../../../fixtures/vectors/job-token.json";
import { Signed } from "../src/components/Signed";
import { RECORDED, REPORTED } from "../src/paris";
import { checkSigned, holds, type SignedNetwork } from "../src/signed";
import { deploymentOf } from "./builders";
import { live } from "./live";

const LIE = 600n;
/** A real token, which stands for two figures. */
const claims = vector.claims.map(hexToBytes);
const shown = { token: vector.token, key: vector.key, claims };

const figure = (label: string, value: bigint) => ({ label, value }) as VintageInput;
/** A ledger on which that token stands for the two numbers of the evening. */
const ledger = (over: Partial<SignedNetwork> = {}): SignedNetwork => ({
  confirmations: ["t1"],
  workflow: vector.workflow,
  shown: async () => shown,
  keys: async () => vector.keys.map((k) => hexToBytes(k.modulus)),
  figures: async () => [figure("REPORTS", REPORTED.value), figure("RECORD", RECORDED.value)],
  claim: ({ value }) =>
    [REPORTED.value, RECORDED.value].includes(value)
      ? claims[value === REPORTED.value ? 0 : 1]!
      : sha256(utf8(`${value}`)),
  ...over,
});

beforeEach(() => void vi.spyOn(console, "warn").mockImplementation(() => {}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("GitHub's signature", () => {
  it("covers both numbers, and not the made-up one", async () => {
    const found = (await checkSigned(ledger(), LIE))!;
    expect(found).toMatchObject({
      tx: "t1",
      kid: vector.keys[vector.key]!.kid,
      genuine: true,
      ourCode: true,
      covered: true,
      count: 2,
      run: String(vector.run),
      repository: vector.repository,
      figures: {
        REPORTS: { value: 220n, hash: vector.claims[0], listed: true },
        RECORD: { value: 189n, hash: vector.claims[1], listed: true },
      },
      lie: { value: LIE, listed: false },
    });
    expect(new Date(found.at * 1000).toISOString()).toMatch(/^2026-12-31T/);
    expect(holds(found)).toBe(true);
  });

  it("isn't GitHub's if a letter of it changed, or if another key made it", async () => {
    const [head, body, signature] = vector.token.split(".") as [string, string, string];
    const other = (signature.startsWith("A") ? "B" : "A") + signature.slice(1);
    for (const change of [
      { token: [head, body, other].join(".") },
      { key: vector.key === 0 ? 1 : 0 },
      { key: vector.keys.length },
    ]) {
      const net = ledger({ shown: async () => ({ ...shown, ...change }) });
      const found = (await checkSigned(net, LIE))!;
      expect([found.genuine, holds(found)]).toEqual([false, false]);
    }
  });

  it("counts only for the code that the witness wants, and only for the list that it was made for", async () => {
    const other = (await checkSigned(ledger({ workflow: `${vector.workflow}0` }), LIE))!;
    expect([other.genuine, other.ourCode, holds(other)]).toEqual([true, false, false]);
    // The made-up number, slipped into the list afterwards.
    const slipped = [...claims, sha256(utf8(`${LIE}`))];
    const longer = ledger({ shown: async () => ({ ...shown, claims: slipped }) });
    const found = (await checkSigned(longer, LIE))!;
    expect(found).toMatchObject({ genuine: true, covered: false, lie: { listed: true } });
    expect(holds(found)).toBe(false);
  });

  it("is looked for in every run, because a later one may only have read newer numbers", async () => {
    const asked = vi.fn(async (tx: string) =>
      tx === "t2" ? shown : { ...shown, claims: [claims[0]!] },
    );
    const net = ledger({ confirmations: ["t0", "t1", "t2", "t3"], shown: asked });
    expect((await checkSigned(net, LIE))?.tx).toBe("t2");
    expect(asked.mock.calls.flat()).toEqual(["t0", "t1", "t2"]);
    expect(await checkSigned(ledger({ confirmations: ["t0"], shown: asked }), LIE)).toBeUndefined();
  });

  it("can't be looked up without both numbers from the oracle", async () => {
    const net = ledger({ figures: async () => [figure("REPORTS", REPORTED.value)] });
    await expect(checkSigned(net, LIE)).rejects.toThrow("the oracle has no RECORD for 20260415");
  });
});

describe("Signed", () => {
  const marks = () =>
    within(screen.getByRole("list"))
      .getAllByRole("img")
      .map((i) => i.getAttribute("aria-label"));
  const check = () =>
    fireEvent.click(screen.getByRole("button", { name: "Check GitHub’s signature" }));

  it("asks six questions and answers them after a click", async () => {
    render(<Signed deployment={live} lie={LIE} networkFor={() => ledger()} />);
    expect(marks()).toEqual(Array(6).fill("waiting"));
    expect(screen.getByText("Is 60 °C one of them?")).toBeTruthy();
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    check();
    expect(
      await screen.findByText("GitHub’s signature covers 22 °C and 18.9 °C, and not 60 °C."),
    ).toBeTruthy();
    expect(marks()).toEqual(Array(6).fill("passed"));
    // The answers can lie below the screen's edge.
    await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1));
    for (const said of ["The signature covers 2 numbers", "60 °C isn’t one of them"])
      expect(screen.getByText(said)).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "The transaction that brought it" }).getAttribute("href"),
    ).toMatch(/testnet\/tx\/t1$/);
  });

  it("marks what doesn't fit", async () => {
    const net = ledger({
      workflow: "someone/else/.github/workflows/witness.yml@0",
      keys: async () => [],
    });
    render(<Signed deployment={live} lie={LIE} networkFor={() => net} />);
    check();
    expect(
      await screen.findByText("This doesn’t add up. The list shows what failed."),
    ).toBeTruthy();
    expect(marks()).toEqual(["failed", "failed", "passed", "passed", "passed", "passed"]);
  });

  it("says when no run has both numbers, and when the network doesn't answer", async () => {
    const nothing = ledger({ confirmations: [] });
    const { rerender } = render(<Signed deployment={live} lie={LIE} networkFor={() => nothing} />);
    check();
    expect(await screen.findByText(/^None of the runs that this page knows/)).toBeTruthy();
    const down = ledger({ keys: () => Promise.reject(new Error("rpc down")) });
    rerender(<Signed deployment={live} lie={LIE} networkFor={() => down} />);
    check();
    expect(await screen.findByText("The network didn’t answer. Try again.")).toBeTruthy();
    expect(marks()).toEqual(Array(6).fill("waiting"));
  });

  it("isn't there without a witness, or before its first run", () => {
    for (const d of [deploymentOf(), { ...live, confirmations: [] }]) {
      const { container } = render(<Signed deployment={d} lie={LIE} />);
      expect(container.innerHTML).toBe("");
    }
  });
});
