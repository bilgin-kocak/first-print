/** Code the page shows. The Rust comes from the example contract that `pnpm test:rust` builds and tests. */
import noteSource from "../../../examples/note/src/lib.rs?raw";
import { GDP, type Deployment } from "./data";
import { HEADLINE } from "./question";

/** The part of the example contract between its `readme` markers, which the README quotes too. */
export const NOTE_COUPON: string = /\/\/ BEGIN readme\n([\s\S]*?)\n\/\/ END readme/.exec(noteSource)?.[1] ?? "";

/** The page's opening question as a Stellar CLI call. `--send=no` only simulates it, so it needs no key. */
export function askCommand(d: Deployment | undefined): string | undefined {
  const oracle = d?.contracts?.oracle?.id;
  const admin = d?.accounts.admin;
  if (!oracle || !admin || d.network !== "testnet") return undefined;
  return [
    "stellar contract invoke --network testnet --send=no \\",
    `  --id ${oracle} \\`,
    `  --source-account ${admin} \\`,
    `  -- resolve --series ${GDP.id} --period ${HEADLINE.period} --policy '"FirstPrint"'`,
  ].join("\n");
}
