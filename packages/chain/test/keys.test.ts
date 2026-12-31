import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PUBLISHED_ATTESTORS, bytesToHex, ed25519PublicKey } from "@first-print/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Keys, attestorRole, deriveRoleSeed } from "../src/index";

const MASTER = "01".repeat(32);

let dir: string;
beforeEach(() => {
  dir = join(mkdtempSync(join(tmpdir(), "fp-keys-")), "keys");
});
afterEach(() => rmSync(join(dir, ".."), { recursive: true, force: true }));

it("the published keys are the same for everybody, and the other roles' are new each time", () => {
  const [a, b] = [Keys.published(), Keys.published()];
  expect(a.attestorSeeds()).toEqual(b.attestorSeeds());
  // As in fixtures/vectors/claims.json.
  expect(a.attestorPublicKeys().map(bytesToHex)).toEqual(
    PUBLISHED_ATTESTORS.map((seed) => bytesToHex(ed25519PublicKey(seed))),
  );
  expect(a.publicKey("admin")).toBe(a.publicKey("admin"));
  expect(a.publicKey("admin")).not.toBe(b.publicKey("admin"));
  expect(a.source).toBe("published");
});

describe("keys from the master seed", () => {
  // Calculated once with Python's hmac. Another result would mean other accounts and attestors than
  // the live ones.
  it.each([
    ["admin", "b5b868171e61830307c25c34e145559e62dee191b40311bb2d2748f9870748c8"],
    ["attestor-0", "d6739dbad7589ec59b82873b9c27676a7b511174180a72cde82cc30a6f07e9df"],
  ])("always gives %s the same key", (role, seed) => {
    expect(bytesToHex(deriveRoleSeed(new Uint8Array(32).fill(1), role))).toBe(seed);
    expect(bytesToHex(Keys.fromEnv({}, { FP_MASTER_SEED: ` ${MASTER}\n` }).seed(role))).toBe(seed);
  });

  it("writes nothing down", () => {
    const keys = Keys.fromEnv(
      { requireMaster: true },
      { FP_MASTER_SEED: MASTER, FP_KEYS_DIR: dir },
    );
    expect(keys.source).toBe("master-seed");
    expect(keys.existing("anybody")?.publicKey()).toBe(keys.publicKey("anybody"));
    expect(existsSync(dir)).toBe(false);
  });

  it.each([`${MASTER.slice(0, 40)} leaked`, `${MASTER}0`, `0${MASTER}`, MASTER.slice(1)])(
    "refuses a malformed seed without repeating it",
    (seed) => {
      const read = () => Keys.fromEnv({}, { FP_MASTER_SEED: seed });
      expect(read).toThrow("FP_MASTER_SEED must be 64 hex characters");
      expect(read).not.toThrow(seed.slice(0, 8));
    },
  );

  it("never falls back to files where the live keys are needed", () => {
    for (const unset of [{}, { FP_MASTER_SEED: "" }, { FP_MASTER_SEED: " " }]) {
      expect(() => Keys.fromEnv({ requireMaster: true }, { ...unset, FP_KEYS_DIR: dir })).toThrow(
        "FP_MASTER_SEED is not set",
      );
    }
  });
});

describe("keys in files", () => {
  const fromFiles = () => Keys.fromEnv({}, { FP_KEYS_DIR: dir });

  it("makes a key once, for its owner's eyes only, and reads it back", () => {
    const made = fromFiles().publicKey("admin");
    expect(fromFiles().publicKey("admin")).toBe(made);
    expect(fromFiles().publicKey("bettor-yes")).not.toBe(made);
    expect(statSync(join(dir, "admin.json")).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(join(dir, "admin.json"), "utf8"))).toMatchObject({
      role: "admin",
      public_key: made,
    });
  });

  it("looks for a key without making one", () => {
    expect(fromFiles().existing("admin")).toBeUndefined();
    expect(existsSync(dir)).toBe(false);
    const made = fromFiles().publicKey("admin");
    expect(fromFiles().existing("admin")?.publicKey()).toBe(made);
  });

  it("gives each attestor a key of its own", () => {
    const keys = fromFiles();
    const attestors = keys.attestorPublicKeys().map(bytesToHex);
    expect(new Set(attestors).size).toBe(3);
    expect(attestors[2]).toBe(bytesToHex(ed25519PublicKey(keys.seed(attestorRole(2)))));
    expect(readdirSync(dir).sort()).toEqual([
      "attestor-0.json",
      "attestor-1.json",
      "attestor-2.json",
    ]);
  });

  it("stops at a damaged key file instead of replacing it", () => {
    fromFiles().seed("admin");
    const file = join(dir, "admin.json");
    writeFileSync(file, "{");
    expect(() => fromFiles().seed("admin")).toThrow();
    expect(readFileSync(file, "utf8")).toBe("{");
  });
});
