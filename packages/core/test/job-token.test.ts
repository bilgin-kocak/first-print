import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createPublicKey, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  bytesToHex,
  claimsAudience,
  hexToBytes,
  keysAudience,
  readJobToken,
  signingKeys,
  type KeyList,
} from "../src";

/** A token that GitHub signed for a run of ours, and the keys it signs with. */
const real = JSON.parse(
  readFileSync(join(__dirname, "../../../fixtures/vectors/job-token.json"), "utf8"),
) as {
  keys: Array<{ kid: string; modulus: string }>;
  key: number;
  workflow: string;
  claims: string[];
  repository: string;
  owner: number;
  run: number;
  token: string;
};
const base64url = (hex: string) => Buffer.from(hex, "hex").toString("base64url");
const jwk = (k: { kid: string; modulus: string }) => ({
  kid: k.kid,
  kty: "RSA",
  n: base64url(k.modulus),
  e: "AQAB",
});
const list: KeyList = { keys: real.keys.map(jwk) };

describe("a token that GitHub signed", () => {
  it("says which code ran, for whom, and what it arrived at", () => {
    const { kid, fields } = readJobToken(real.token);
    expect(kid).toBe(real.keys[real.key]!.kid);
    expect(fields).toMatchObject({
      iss: "https://token.actions.githubusercontent.com",
      job_workflow_ref: real.workflow,
      repository: real.repository,
      repository_owner_id: String(real.owner),
      run_id: String(real.run),
      runner_environment: "github-hosted",
      aud: claimsAudience(real.claims.map(hexToBytes)),
    });
  });

  it("is signed with the key that it names", () => {
    const key = createPublicKey({ key: jwk(real.keys[real.key]!), format: "jwk" });
    const [head, body, signature] = real.token.split(".");
    const signed = Buffer.from(`${head}.${body}`);
    expect(verify("RSA-SHA256", signed, key, Buffer.from(signature!, "base64url"))).toBe(true);
  });

  it.each(["", "a.b.c", "e30.e30.c2ln", "bm90IGpzb24.e30.c2ln"])("%j isn't one", (token) => {
    expect(() => readJobToken(token)).toThrow();
  });
});

describe("GitHub's list of keys", () => {
  it("gives the moduli by name", () => {
    const keys = signingKeys(list);
    expect([...keys].map(([kid, n]) => ({ kid, modulus: bytesToHex(n) }))).toEqual(real.keys);
  });

  it("is read without the keys that the contract can't use", () => {
    const [good] = list.keys;
    const others = [
      { ...good!, kid: "another exponent", e: "Aw" },
      { ...good!, kid: "another kind", kty: "EC" },
      { ...good!, kid: "a longer one", n: base64url("ab".repeat(384)) },
    ];
    expect([...signingKeys({ keys: [...others, good!] }).keys()]).toEqual([good!.kid]);
  });
});

it("the two audiences name what they are for", () => {
  const parts = [hexToBytes("01".repeat(32)), hexToBytes("02".repeat(32))];
  const hash = /[0-9a-f]{64}$/;
  expect(claimsAudience(parts)).toMatch(/^first-print:/);
  expect(keysAudience(parts)).toMatch(/^first-print-keys:/);
  expect(hash.exec(claimsAudience(parts))![0]).toBe(hash.exec(keysAudience(parts))![0]);
  expect(claimsAudience(parts.toReversed())).not.toBe(claimsAudience(parts));
});
