import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keys } from "@first-print/chain";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { signer } from "../src/signer";

let dir: string;
beforeEach(() => {
  dir = join(mkdtempSync(join(tmpdir(), "fp-signer-")), "keys");
});
afterEach(() => rmSync(join(dir, ".."), { recursive: true, force: true }));

const seeded = (byte: string) => Keys.fromEnv({}, { FP_MASTER_SEED: byte.repeat(32) });

describe("signer", () => {
  it("gives the key of an account of the deployment", () => {
    const keys = seeded("01");
    expect(
      signer({ accounts: { admin: keys.publicKey("admin") } }, "admin", keys).publicKey(),
    ).toBe(keys.publicKey("admin"));
  });

  it("refuses a role that the deployment doesn't have", () => {
    const accounts = { admin: "GA", "bettor-yes": "GB" };
    expect(() => signer({ accounts }, "bettor", seeded("01"))).toThrow(
      "this deployment has no bettor account, only admin, bettor-yes",
    );
  });

  it("refuses another run's key", () => {
    const account = seeded("02").publicKey("admin");
    expect(() => signer({ accounts: { admin: account } }, "admin", seeded("01"))).toThrow(
      `this deployment's admin is ${account}, and there is another one in FP_MASTER_SEED`,
    );
  });

  it("doesn't make up a key when there is none", () => {
    const account = seeded("02").publicKey("admin");
    const files = Keys.fromEnv({}, { FP_KEYS_DIR: dir });
    expect(() => signer({ accounts: { admin: account } }, "admin", files)).toThrow(
      `this deployment's admin is ${account}, and there is none in ${dir}`,
    );
    expect(existsSync(dir)).toBe(false);
  });
});
