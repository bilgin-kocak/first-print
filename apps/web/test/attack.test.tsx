import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AttestorSig, VintageInput } from "@first-print/bindings/oracle";
import {
  BEA_GDP_EXTRACTOR_ID,
  ed25519PublicKey,
  hexToBytes,
  sha256,
  signMessage,
  utf8,
  verifyMessage,
} from "@first-print/core";
import original from "../../../fixtures/live/propose-2026q3-adv.json";
import {
  ATTACKS,
  BAD_SIGNATURE,
  attack,
  attackChain,
  signaturesIn,
  targetOf,
  type AttackChain,
  type Reply,
  type attackForReal,
} from "../src/attack";
import { Attack } from "../src/components/Attack";
import { callIn } from "../src/contract-call";
import { deploymentOf } from "./builders";
import { posting } from "./helpers";
import { live } from "./live";

const target = targetOf(live)!;
const { message } = attackChain(live);

// The errors' own texts go to the console, not to the page.
beforeEach(() => void vi.spyOn(console, "warn").mockImplementation(() => {}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const adv: VintageInput = {
  label: "ADV",
  value: 34n,
  released_at: 1_793_277_000n,
  doc_sha256: new Uint8Array(32).fill(1),
  extractor: new Uint8Array(32).fill(2),
  anchor: {
    tier: { tag: "GovAnchored", values: undefined },
    tx_hash: new Uint8Array(32).fill(3),
    ledger: 9,
    posted_at: 1_793_289_063n,
  },
};
const SEEDS = [1, 2, 3].map((n) => new Uint8Array(32).fill(n));
const sign = (period: number, v: VintageInput): AttestorSig[] =>
  SEEDS.slice(0, 2).map((seed, index) => ({ index, sig: signMessage(seed, message(period, v)) }));

/**
 * The oracle's and the market's checks, in the contracts' order, for attestors whose keys the test
 * holds.
 */
function contracts(over: Partial<AttackChain> = {}) {
  const proposals: Array<{ period: number; v: VintageInput; sigs: AttestorSig[] }> = [];
  const refuse = (code: string) => Promise.resolve({ code });
  const chain: AttackChain = {
    stored: async () => adv,
    now: async () => 1_798_000_000n,
    signatures: async () => sign(target.period, adv),
    message,
    propose: async (period, v, sigs) => {
      proposals.push({ period, v, sigs });
      if (period === target.period) return refuse("LabelExists");
      if (v.anchor.posted_at < v.released_at) return refuse("AnchorBeforeRelease");
      if (sigs.length < 2) return refuse("ThresholdNotMet");
      for (const s of sigs) {
        if (!verifyMessage(ed25519PublicKey(SEEDS[s.index]!), message(period, v), s.sig))
          return refuse(BAD_SIGNATURE);
      }
      return undefined;
    },
    throwOut: () => refuse("NotDisputed"),
    bet: () => refuse("BettingClosed"),
    ...over,
  };
  return { chain, proposals };
}

describe("attack", () => {
  it("aims at the newest first print on record and the quarter after it", () => {
    expect(target).toMatchObject({
      period: 20263,
      value: 34n,
      next: 20264,
      attestors: { threshold: 2, count: 3 },
      market: { id: 0, closesAt: 1798032540 },
    });
    expect(targetOf({ ...live, vintages: [] })).toBeUndefined();
  });

  it("reports what the contracts answer to every try", async () => {
    const { chain } = contracts();
    const said = await Promise.all(ATTACKS.map((id) => attack(chain, target, id, 50n)));
    expect(said).toEqual(
      [
        "LabelExists",
        "NotDisputed",
        "ThresholdNotMet",
        BAD_SIGNATURE,
        BAD_SIGNATURE,
        "BettingClosed",
      ].map((code) => ({ state: "refused", code })),
    );
  });

  it("asks for the visitor's figure, and for nothing the contract would refuse on another ground", async () => {
    const { chain, proposals } = contracts();
    await attack(chain, target, "overwrite", 50n);
    await attack(chain, target, "forge", 50n);
    expect(proposals[0]).toEqual({ period: 20263, v: { ...adv, value: 50n }, sigs: [] });
    expect(proposals[1]).toMatchObject({ period: 20264, v: { label: "ADV", value: 50n } });
    expect(proposals[1]!.v.doc_sha256).not.toEqual(adv.doc_sha256);
    expect(proposals[1]!.sigs.map((s) => [s.index, s.sig.length])).toEqual([
      [0, 64],
      [1, 64],
    ]);
  });

  it("calls an accepted try accepted: enough real keys would get a figure in", async () => {
    const { chain, proposals } = contracts();
    await attack(chain, target, "invent", 50n);
    chain.signatures = async () => sign(20264, proposals[0]!.v);
    expect(await attack(chain, target, "borrow", 50n)).toEqual({ state: "accepted" });
  });

  it("never turns a network failure into a refusal", async () => {
    const { chain } = contracts({ stored: () => Promise.reject(new Error("rpc down")) });
    expect(await attack(chain, target, "overwrite", 50n)).toEqual({
      state: "unread",
      error: "the network gave no clear answer",
    });
  });

  it("reads the attestors' real signatures, which fit the figure they signed and no other", async () => {
    const call = callIn(original.envelope_xdr, live.network_passphrase);
    expect([call.contract, call.name]).toEqual([live.contracts.oracle.id, "propose"]);
    const sigs = signaturesIn(call);
    expect(original.hash).toBe(target.proposeTx);
    expect(sigs.map((s) => s.index)).toEqual([0, 1, 2]);
    const stored = live.vintages.find((v) => v.propose_tx === target.proposeTx)!;
    const memo = posting(stored.commerce_tx!);
    const signed: VintageInput = {
      label: stored.label,
      value: BigInt(stored.value),
      released_at: BigInt(stored.released_at),
      doc_sha256: hexToBytes(stored.doc_sha256),
      extractor: sha256(utf8(BEA_GDP_EXTRACTOR_ID)),
      anchor: {
        tier: { tag: "GovAnchored", values: undefined },
        tx_hash: hexToBytes(memo.tx_hash),
        ledger: memo.ledger,
        posted_at: BigInt(Date.parse(memo.posted_at) / 1000),
      },
    };
    for (const { index, sig } of sigs) {
      const key = hexToBytes(live.attestors!.public_keys_hex[index]!);
      expect(verifyMessage(key, message(target.period, signed), sig)).toBe(true);
      expect(verifyMessage(key, message(target.period, { ...signed, value: 50n }), sig)).toBe(
        false,
      );
    }
  });
});

describe("Attack", () => {
  const row = (name: string) => within(screen.getByRole("listitem", { name }));

  it("tries all six and explains each refusal", async () => {
    render(<Attack deployment={live} chainFor={() => contracts().chain} />);
    expect(screen.getAllByText("Not tried yet")).toHaveLength(6);
    fireEvent.click(screen.getByRole("button", { name: "Try all 6" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("All 6 refused."));
    expect(row("Change the first print").getByText("LabelExists")).toBeTruthy();
    expect(
      row("Change the first print").getByText(/no call that changes or deletes one/),
    ).toBeTruthy();
    expect(row("Use the admin’s key").getByText("NotDisputed")).toBeTruthy();
    expect(
      row("Publish a figure yourself").getByText(/signatures from 2 of the 3 attestors/),
    ).toBeTruthy();
    expect(
      row("Bet after the close").getByText(/Betting closed on Dec 23, 2026, 13:29 UTC/),
    ).toBeTruthy();
  });

  it("says before the tries what would work: the author's own keys", () => {
    const { container } = render(<Attack deployment={live} />);
    const limit = screen.getByText(
      "What would work today is the author’s own keys.",
    ).parentElement!;
    expect(limit.textContent).toContain(
      "One person holds all of them in this version: 2 of the 3 attestor keys can publish a false new figure",
    );
    expect(limit.textContent).toContain("No key changes a figure that is already final");
    expect(
      limit.compareDocumentPosition(container.querySelector(".attacks")!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("puts the visitor's figure into the tries and forgets the answers for another one", async () => {
    render(<Attack deployment={live} chainFor={() => contracts().chain} />);
    fireEvent.click(row("Change the first print").getByRole("button"));
    await waitFor(() => expect(row("Change the first print").getByText("Refused")).toBeTruthy());
    fireEvent.change(screen.getByLabelText(/The figure you want/), { target: { value: "-1.5" } });
    expect(
      row("Change the first print").getByText("Record -1.5% for Q3 2026 instead of 3.4%."),
    ).toBeTruthy();
    expect(screen.getAllByText("Not tried yet")).toHaveLength(6);
    fireEvent.change(screen.getByLabelText(/The figure you want/), { target: { value: "" } });
    const all = screen.getByRole("button", { name: "Try all 6" });
    expect(all.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(all);
    expect(screen.queryByText("Asking the contract…")).toBeNull();
  });

  it("names no figure that nobody typed", async () => {
    render(<Attack deployment={live} chainFor={() => contracts().chain} />);
    const type = (value: string) =>
      fireEvent.change(screen.getByLabelText(/The figure you want/), { target: { value } });
    const record = (figure: string) =>
      row("Change the first print").queryByText(`Record ${figure} for Q3 2026 instead of 3.4%.`);

    type("0");
    fireEvent.click(row("Change the first print").getByRole("button"));
    await waitFor(() => expect(row("Change the first print").getByText("Refused")).toBeTruthy());
    // None of these is a zero, so the contract's answer to 0.0% says nothing about them.
    for (const no of ["", "100", "-100", "99.96"]) {
      type(no);
      expect(record("your figure")).toBeTruthy();
      expect(screen.getAllByText("Not tried yet")).toHaveLength(6);
      expect(screen.getByRole("status").textContent).toBe("Type a number between −99.9 and 99.9.");
    }
    type("99.94");
    expect(record("99.9%")).toBeTruthy();
    type("0");
    expect(row("Change the first print").getByText("Refused")).toBeTruthy();
  });

  it("shows an accepted call and a missing answer as what they are", async () => {
    const chain = contracts({
      throwOut: async () => undefined,
      bet: () => Promise.reject(new Error("rpc down")),
    }).chain;
    render(<Attack deployment={live} chainFor={() => chain} />);
    fireEvent.click(screen.getByRole("button", { name: "Try all 6" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("4 of 6 refused."));
    expect(row("Use the admin’s key").getByText("Accepted")).toBeTruthy();
    expect(row("Bet after the close").getByText("No answer")).toBeTruthy();
    expect(
      row("Bet after the close").getByText("No result: the network gave no clear answer."),
    ).toBeTruthy();
    expect(row("Bet after the close").queryByText("Refused")).toBeNull();
  });

  it("gives another answer than the expected one without the wrong reason", async () => {
    const chain = contracts({ throwOut: async () => ({ code: "VintageNotFound" }) }).chain;
    render(<Attack deployment={live} chainFor={() => chain} />);
    fireEvent.click(row("Use the admin’s key").getByRole("button"));
    await waitFor(() =>
      expect(row("Use the admin’s key").getByText("VintageNotFound")).toBeTruthy(),
    );
    expect(row("Use the admin’s key").queryByText(/challenged in time/)).toBeNull();
  });

  it("sends a refused try for real once the visitor asks, and links the failed transaction", async () => {
    const tx = "ab".repeat(32);
    const sent: unknown[] = [];
    let answer!: (o: Reply) => void;
    const sendFor = (...args: Parameters<typeof attackForReal>) => {
      sent.push(args.slice(2));
      return new Promise<Reply>((r) => (answer = r));
    };
    render(<Attack deployment={live} chainFor={() => contracts().chain} sendFor={sendFor} />);
    expect(screen.queryByRole("button", { name: /Send it anyway/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try all 6" }));
    await waitFor(() =>
      expect(screen.getAllByRole("button", { name: /Send it anyway/ })).toHaveLength(5),
    );
    const send = screen.getByRole("button", { name: "Send it anyway: Change the first print" });
    send.focus();
    fireEvent.click(send);
    // The button is gone, so the text that took its place has the keyboard's focus.
    expect(document.activeElement).toBe(
      row("Change the first print").getByText("Sending it from a new test account…").parentElement,
    );
    expect(sent).toEqual([["overwrite", 50n]]);
    answer({ state: "refused", code: "LabelExists", tx });
    const link = await row("Change the first print").findByRole("link", {
      name: "a failed transaction",
    });
    expect(link.getAttribute("href")).toBe(`https://stellar.expert/explorer/testnet/tx/${tx}`);
  });

  it("says when a real try didn't get through, and offers it again", async () => {
    const sendFor = async (): Promise<Reply> => ({
      state: "unread",
      error: "friendbot didn’t answer",
    });
    render(<Attack deployment={live} chainFor={() => contracts().chain} sendFor={sendFor} />);
    fireEvent.click(row("Bet after the close").getByRole("button"));
    fireEvent.click(
      await row("Bet after the close").findByRole("button", { name: /Send it anyway/ }),
    );
    await waitFor(() =>
      expect(
        row("Bet after the close").getByText(/No result: friendbot didn’t answer\./),
      ).toBeTruthy(),
    );
    expect(row("Bet after the close").getByRole("button", { name: /Send it anyway/ })).toBeTruthy();
    expect(row("Bet after the close").queryByRole("link")).toBeNull();
  });

  it("links the transaction when nobody has seen what became of a real try", async () => {
    const tx = "ab".repeat(32);
    const sendFor = async (): Promise<Reply> => ({
      state: "unread",
      error: "the network gave no clear answer",
      tx,
    });
    render(<Attack deployment={live} chainFor={() => contracts().chain} sendFor={sendFor} />);
    fireEvent.click(row("Bet after the close").getByRole("button"));
    fireEvent.click(
      await row("Bet after the close").findByRole("button", { name: /Send it anyway/ }),
    );
    const link = await row("Bet after the close").findByRole("link", { name: "See if it landed" });
    expect(link.getAttribute("href")).toBe(`https://stellar.expert/explorer/testnet/tx/${tx}`);
  });

  it("has no admin's key to send with, so it links what the demo's own admin tried", async () => {
    const hash = "cd".repeat(32);
    const at = "2026-12-25T02:50:00Z";
    const demo = deploymentOf({
      txs: [
        { label: "x", hash: "ef".repeat(32), at },
        { label: "throw out", hash, at, refused: "NotDisputed" },
      ],
    });
    render(<Attack deployment={live} demo={demo} chainFor={() => contracts().chain} />);
    expect(row("Use the admin’s key").queryByRole("link")).toBeNull();
    fireEvent.click(row("Use the admin’s key").getByRole("button"));
    const link = await row("Use the admin’s key").findByRole("link", {
      name: "a failed transaction",
    });
    expect(link.getAttribute("href")).toContain(hash);
    expect(row("Use the admin’s key").queryByRole("button", { name: /Send it anyway/ })).toBeNull();
  });

  it("leaves out the bet where there is no market to bet on", () => {
    render(<Attack deployment={{ ...live, markets: [] }} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
    expect(screen.getByRole("button", { name: "Try all 5" })).toBeTruthy();
    expect(screen.queryByText("Bet after the close")).toBeNull();
  });

  it("isn't there without an oracle", () => {
    const { container } = render(<Attack />);
    expect(container.innerHTML).toBe("");
  });
});
