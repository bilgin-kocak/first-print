/**
 * docs/INTERFACE.md is written by hand. The contracts' own specification says whether it is
 * complete.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Client as FeedClient, Error as FeedError } from "@first-print/bindings/feed";
import { Client as MarketClient, Error as MarketError } from "@first-print/bindings/market";
import { Client as OracleClient, Error as OracleError } from "@first-print/bindings/oracle";
import { Client as WitnessClient, Error as WitnessError } from "@first-print/bindings/witness";
import { describe, expect, it } from "vitest";

const text = readFileSync(resolve(__dirname, "../../docs/INTERFACE.md"), "utf8");
const chapters = new Map(
  text
    .split(/^## /m)
    .slice(1)
    .map((c) => [c.slice(0, c.indexOf("\n")), c]),
);

const at = {
  contractId: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM",
  rpcUrl: "https://rpc.test",
  networkPassphrase: "test",
};

describe.each([
  { title: "Oracle", client: new OracleClient(at), errors: OracleError },
  { title: "Witness", client: new WitnessClient(at), errors: WitnessError },
  { title: "Market", client: new MarketClient(at), errors: MarketError },
  { title: "Price feed", client: new FeedClient(at), errors: FeedError },
])("docs/INTERFACE.md on the $title", ({ title, client, errors }) => {
  const chapter = chapters.get(title)!;

  it("lists every function with its arguments", () => {
    const documented = [...chapter.matchAll(/^\| `(\w+\([^`]*\))` \|/gm)].map((m) => m[1]!);
    const real = client.spec
      .funcs()
      .map((f) => `${f.name.toString()}(${f.inputs.map((i) => i.name.toString()).join(", ")})`)
      .filter((f) => !f.startsWith("__"));
    expect(documented.sort()).toEqual(real.sort());
  });

  it("lists every error with its code", () => {
    const documented = [...chapter.matchAll(/^\| (\d+) \| `(\w+)` \|/gm)].map((m) => [
      Number(m[1]),
      m[2],
    ]);
    expect(documented).toEqual(
      Object.entries(errors).map(([code, e]) => [Number(code), e.message]),
    );
  });
});
