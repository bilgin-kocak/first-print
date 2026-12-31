/**
 * What GitHub signed for our figures, checked in the visitor's browser: a run of our public code
 * showed the witness a token from GitHub, and the ledger still has it.
 */
import type { VintageInput } from "@first-print/bindings/oracle";
import { witnessClient } from "@first-print/chain/clients";
import { read } from "@first-print/chain/tx";
import { bytesToHex, claimsAudience, readJobToken, utf8 } from "@first-print/core";
import { idOf, netOf, readPeriod } from "./chain";
import { claimToSign } from "./claims";
import { readCall } from "./contract-call";
import { PARIS, type Deployment } from "./data";
import { EVENING, type ParisLabel } from "./paris";

/** What a run showed the witness. */
export interface Shown {
  /** GitHub's, signed with the key at this place in the witness's list. */
  token: string;
  key: number;
  /** The hashes of the figures that the code read. */
  claims: readonly Uint8Array[];
}

/** What the check reads. Tests stand in for the network. */
export interface SignedNetwork {
  /** The transactions that runs of ours came with, oldest first. */
  confirmations: readonly string[];
  /** The code that the witness wants to have run. */
  workflow: string;
  shown(tx: string): Promise<Shown>;
  /** GitHub's public keys, as the witness holds them. */
  keys(): Promise<readonly Uint8Array[]>;
  /** Both numbers of the evening, as the oracle has them. */
  figures(): Promise<readonly VintageInput[]>;
  /** The hash that stands for a figure of that day. */
  claim(v: VintageInput): Uint8Array;
}

export function signedNetwork(d: Deployment): SignedNetwork {
  const net = netOf(d);
  const at = { series: PARIS.id, period: EVENING };
  return {
    confirmations: (d.confirmations ?? []).map((c) => c.tx),
    workflow: d.contracts.witness?.workflow ?? "",
    shown: async (tx) => {
      const { contract, name, args } = await readCall(net, tx);
      if (contract !== idOf(d, "witness") || name !== "confirm")
        throw new Error(`${tx} isn't a confirmation`);
      const [token, key, claims] = args as [Uint8Array, number, Uint8Array[]];
      return { token: new TextDecoder().decode(token), key, claims };
    },
    keys: async () =>
      (await read("witness.config", witnessClient(net, idOf(d, "witness")).config())).keys,
    figures: async () =>
      (await readPeriod(d, at.series, at.period)).vintages
        .filter((v) => v.status.tag !== "Voided")
        .map((v) => v.input),
    claim: (v) => claimToSign(net, d.contracts.oracle.id, at, v),
  };
}

const RS256 = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
const fromBase64url = (text: string) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

/** Whether the token's signature was made with this key, by the browser's own crypto. */
export async function genuine(token: string, modulus: Uint8Array): Promise<boolean> {
  const [head, body, signature] = token.split(".") as [string, string, string];
  const { subtle } = globalThis.crypto;
  const jwk = { kty: "RSA", n: base64url(modulus), e: "AQAB" };
  const key = await subtle.importKey("jwk", jwk, RS256, false, ["verify"]);
  return subtle.verify(
    RS256,
    key,
    fromBase64url(signature),
    utf8(`${head}.${body}`) as Uint8Array<ArrayBuffer>,
  );
}

/** A figure's hash, and whether it is among those that GitHub signed for. */
export interface Listed {
  value: bigint;
  hash: string;
  listed: boolean;
}

export interface Signed {
  tx: string;
  /** GitHub's name for the key that it signed with. */
  kid: string;
  genuine: boolean;
  /** The run and the repository that started it. */
  run: string;
  repository: string;
  /** When GitHub signed, in unix seconds. */
  at: number;
  /** Whether the witness's code ran, and on a machine of GitHub's. */
  ourCode: boolean;
  /** Whether the signature covers this list of hashes, and how long that is. */
  covered: boolean;
  count: number;
  figures: Record<ParisLabel, Listed>;
  /** The made-up number, in a claim that is otherwise the airport's. */
  lie: Listed;
}

/** True if GitHub's signature stands behind both numbers, and not behind the made-up one. */
export const holds = ({ genuine, ourCode, covered, figures, lie }: Signed): boolean =>
  genuine && ourCode && covered && Object.values(figures).every((f) => f.listed) && !lie.listed;

/**
 * Finds the run that read both numbers of the evening and checks what GitHub signed for it. `lie`,
 * in tenths of a degree, is looked up as well. Nothing if no run that the page knows read them.
 */
export async function checkSigned(net: SignedNetwork, lie: bigint): Promise<Signed | undefined> {
  const [keys, stored] = await Promise.all([net.keys(), net.figures()]);
  const input = (label: ParisLabel) => {
    const found = stored.find((v) => v.label === label);
    if (!found) throw new Error(`the oracle has no ${label} for ${EVENING}`);
    return found;
  };
  const hash = (v: VintageInput) => bytesToHex(net.claim(v));
  const [reports, record] = [input("REPORTS"), input("RECORD")];

  for (const tx of net.confirmations) {
    const { token, key, claims } = await net.shown(tx);
    const list = new Set(claims.map(bytesToHex));
    const look = (v: VintageInput): Listed => ({
      value: v.value,
      hash: hash(v),
      listed: list.has(hash(v)),
    });
    const figures = { REPORTS: look(reports), RECORD: look(record) };
    if (!figures.REPORTS.listed || !figures.RECORD.listed) continue;
    const { kid, fields } = readJobToken(token);
    const modulus = keys[key];
    return {
      tx,
      kid,
      genuine: modulus !== undefined && (await genuine(token, modulus)),
      run: String(fields["run_id"]),
      repository: String(fields["repository"]),
      at: Number(fields["iat"]),
      ourCode:
        fields["job_workflow_ref"] === net.workflow &&
        fields["runner_environment"] === "github-hosted",
      covered: fields["aud"] === claimsAudience(claims),
      count: claims.length,
      figures,
      lie: look({ ...reports, value: lie }),
    };
  }
  return undefined;
}
