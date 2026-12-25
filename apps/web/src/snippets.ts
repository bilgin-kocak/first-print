/**
 * Code the page shows. The Rust comes from the example contract that `pnpm test:rust` builds and
 * tests.
 */
import noteSource from "../../../examples/note/src/lib.rs?raw";
import { GDP, type Deployment } from "./data";
import { HEADLINE } from "./question";

/** The part of the example contract between its `readme` markers, which the README quotes too. */
export const NOTE_COUPON: string =
  /\/\/ BEGIN readme\n([\s\S]*?)\n\/\/ END readme/.exec(noteSource)?.[1] ?? "";

/** A Stellar CLI call that only reads. `--send=no` simulates it, so it needs no key. */
function simulate(
  d: Deployment | undefined,
  id: string | undefined,
  call: string,
): string | undefined {
  const source = d?.accounts.admin;
  if (!id || !source || d.network !== "testnet") return undefined;
  return [
    "stellar contract invoke --network testnet --send=no \\",
    `  --id ${id} \\`,
    `  --source-account ${source} \\`,
    `  -- ${call}`,
  ].join("\n");
}

/** The page's opening question, asked of the oracle. */
export const askCommand = (d: Deployment | undefined) =>
  simulate(
    d,
    d?.contracts.oracle.id,
    `resolve --series ${GDP.id} --period ${HEADLINE.period} --policy '"FirstPrint"'`,
  );

/** The second estimate, asked of the feed the way a contract that reads prices does. */
export const feedCommand = (d: Deployment | undefined) =>
  simulate(d, d?.contracts.feed?.id, `lastprice --asset '{"Other":"${HEADLINE.period}_SECOND"}'`);
