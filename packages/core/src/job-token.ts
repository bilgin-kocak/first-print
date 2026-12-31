/**
 * The token that GitHub Actions signs for a job, as contracts/witness checks it on chain: what to
 * ask GitHub for, and which of its keys signed. fixtures/vectors/job-token.json has a real one,
 * which the contract's tests and ours both read.
 */
import { base64ToBytes, sha256Hex } from "./bytes";

export const GITHUB_KEYS_URL = "https://token.actions.githubusercontent.com/.well-known/jwks";

const hashOf = (parts: readonly Uint8Array[]): string =>
  sha256Hex(Uint8Array.from(parts.flatMap((p) => [...p])));

/** The audience of a token that says: this code arrived at these claims. */
export const claimsAudience = (claims: readonly Uint8Array[]): string =>
  `first-print:${hashOf(claims)}`;

/** The audience of a token that says: this code read these keys in GitHub's own list. */
export const keysAudience = (moduli: readonly Uint8Array[]): string =>
  `first-print-keys:${hashOf(moduli)}`;

const base64url = (text: string): Uint8Array =>
  base64ToBytes(text.replaceAll("-", "+").replaceAll("_", "/"));

/** GitHub's list of keys, as far as we read it. */
export interface KeyList {
  keys: Array<{ kid: string; kty: string; n: string; e: string }>;
}

/**
 * The keys that the contract can use, by name: 2048-bit RSA with the exponent 65537. GitHub has no
 * others so far.
 */
export function signingKeys({ keys }: KeyList): Map<string, Uint8Array> {
  const usable = new Map<string, Uint8Array>();
  for (const { kid, kty, n, e } of keys) {
    const modulus = base64url(n);
    if (kty === "RSA" && e === "AQAB" && modulus.length === 256) usable.set(kid, modulus);
  }
  return usable;
}

/** What a token says. Its signature is for the contract to check. */
export function readJobToken(token: string): { kid: string; fields: Record<string, unknown> } {
  const [header, fields] = token.split(".").map((part, i) =>
    // The third part is the signature.
    i < 2 ? (JSON.parse(new TextDecoder().decode(base64url(part))) as Record<string, unknown>) : {},
  );
  if (typeof header?.kid !== "string" || !fields) throw new Error("this isn't a job token");
  return { kid: header.kid, fields };
}
