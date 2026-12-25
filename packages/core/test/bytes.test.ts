import { describe, expect, it } from "vitest";
import { base64ToBytes, bytesToHex, hexToBytes, sha256Hex, utf8 } from "../src";

describe("hex", () => {
  it("reads back what it wrote, in either case", () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(hexToBytes(bytesToHex(bytes))).toEqual(bytes);
    expect(hexToBytes("00FF10")).toEqual(new Uint8Array([0, 255, 16]));
    expect(hexToBytes("")).toEqual(new Uint8Array(0));
  });

  it.each(["abc", "zz", "0x00", "00 11", "00zz", "zz00"])("refuses %j", (text) => {
    expect(() => hexToBytes(text)).toThrow(`invalid hex string (length ${text.length})`);
  });
});

describe("base64", () => {
  it("gives the bytes themselves, not text", () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(base64ToBytes(Buffer.from(bytes).toString("base64"))).toEqual(bytes);
  });

  it("refuses what isn't base64", () => {
    expect(() => base64ToBytes("not base64!")).toThrow();
  });
});

describe("sha256Hex", () => {
  it("hashes like the reference SHA-256", () => {
    expect(sha256Hex(utf8("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});
