// @vitest-environment node
import {
  Account,
  Contract,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  xdr,
} from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hexToBytes, utf8 } from "@first-print/core";
import vector from "../../../fixtures/vectors/job-token.json";
import { signedNetwork } from "../src/signed";
import { live } from "./live";

const claims = vector.claims.map(hexToBytes);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the transaction that brought GitHub's signature", () => {
  /** What Horizon has for a call of `name` on the contract `id`. */
  const horizon = (id: string, name: string) => {
    const tx = new TransactionBuilder(new Account(Keypair.random().publicKey(), "1"), {
      fee: "100",
      networkPassphrase: live.network_passphrase,
    })
      .addOperation(
        new Contract(id).call(
          name,
          nativeToScVal(utf8(vector.token)),
          nativeToScVal(vector.key, { type: "u32" }),
          xdr.ScVal.scvVec(claims.map((c) => nativeToScVal(c))),
        ),
      )
      .setTimeout(0)
      .build();
    const asked = vi.fn(
      async (_url: string) => new Response(JSON.stringify({ envelope_xdr: tx.toXDR() })),
    );
    vi.stubGlobal("fetch", asked);
    return asked;
  };
  const net = signedNetwork(live);

  it("is one of those in the deployment file, and has the token and the list in it", async () => {
    const asked = horizon(live.contracts.witness!.id, "confirm");
    expect(net.confirmations).toContain(live.confirmations![0]!.tx);
    expect(net.workflow).toBe(live.contracts.witness!.workflow);
    const got = await net.shown(net.confirmations[0]!);
    expect(asked.mock.calls[0]![0]).toMatch(new RegExp(`/transactions/${net.confirmations[0]}$`));
    expect({ ...got, claims: got.claims.map((c) => new Uint8Array(c)) }).toEqual({
      token: vector.token,
      key: vector.key,
      claims,
    });
  });

  it("is refused if it called another contract, or another function", async () => {
    horizon(live.contracts.oracle.id, "confirm");
    await expect(net.shown("t1")).rejects.toThrow("t1 isn't a confirmation");
    horizon(live.contracts.witness!.id, "renew");
    await expect(net.shown("t1")).rejects.toThrow("t1 isn't a confirmation");
  });
});
