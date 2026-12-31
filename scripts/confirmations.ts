/**
 * Writes down which runs on GitHub have confirmed figures to the witness of each deployment, from
 * the events on the ledger:
 *
 *   pnpm confirmations
 *
 * It only reads the network. An RPC node forgets events after about a week, so what a file has
 * stays there.
 */
import { join } from "node:path";
import { DeploymentFile, confirmations, writeNetwork } from "@first-print/chain";
import { repoRoot } from "@first-print/watcher";
import { LIVE_PATH, OPEN_PATH } from "./docs/format";

const net = writeNetwork();
for (const path of [LIVE_PATH, OPEN_PATH]) {
  const file = DeploymentFile.load(join(repoRoot(), path));
  const known = (file.data.confirmations ??= []);
  const seen = new Set(known.map((c) => c.tx));
  const news = (await confirmations(net, file.contract("witness").id)).filter(
    (c) => !seen.has(c.tx),
  );
  known.push(...news);
  if (news.length) file.save();
  console.log(`${path}: ${news.length} new, ${known.length} in all`);
}
