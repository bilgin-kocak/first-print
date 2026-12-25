import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { sha256Hex } from "@first-print/core";
import { describe, expect, it } from "vitest";
import type { ThirdPartySource } from "../src/index.js";

const dir = fileURLToPath(new URL("../../../fixtures/third-party/stellar-hedge/", import.meta.url));
const source = JSON.parse(readFileSync(`${dir}source.json`, "utf8")) as ThirdPartySource;

describe("the other author's published contracts", () => {
  it.each(source.contracts)(
    "$file is the code recorded for its testnet contract",
    ({ file, sha256 }) => {
      expect(sha256Hex(readFileSync(dir + file))).toBe(sha256);
    },
  );

  it("come with their licence and their author's name", () => {
    expect(source.license).toBe("MIT");
    expect(readFileSync(`${dir}LICENSE`, "utf8")).toContain(source.author);
  });
});
