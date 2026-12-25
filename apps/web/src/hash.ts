import { bytesToHex } from "@first-print/core";

/** SHA-256 in the browser's own crypto, so the check doesn't depend on our code's hash function. */
export async function sha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  const view = data instanceof Uint8Array ? data : new Uint8Array(data);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", view as Uint8Array<ArrayBuffer>);
  return bytesToHex(new Uint8Array(digest));
}
