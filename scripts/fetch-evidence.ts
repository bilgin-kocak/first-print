/**
 * Fetches the public records that the README and the web app quote on which
 * version of a figure counts, and writes them to fixtures/markets/, rules/,
 * cases/ and feeds/. `contracts` fetches the published code of the other
 * author's market that the demo settles on GDP, into fixtures/third-party/.
 * Needs network access; needs no account. Any record that doesn't read as
 * expected is refused, and its file stays as it was.
 *
 *   pnpm fetch:evidence [markets|answers|terms|weather|rules|storm|correction|feeds|contracts|stellar|landfalls|paris|open]
 */
import { answers } from "./evidence/answers";
import { correction, rules, storm } from "./evidence/cases";
import { feeds } from "./evidence/feeds";
import { landfalls } from "./evidence/landfalls";
import { markets, open, terms } from "./evidence/markets";
import { paris } from "./evidence/paris";
import { contracts, stellar } from "./evidence/stellar";
import { weather } from "./evidence/weather";

/**
 * `open` comes last: once its markets have closed it refuses, and by then the others are written.
 */
const all = {
  markets,
  answers,
  terms,
  weather,
  rules,
  storm,
  correction,
  feeds,
  contracts,
  stellar,
  landfalls,
  paris,
  open,
};
const asked = process.argv.slice(2);
for (const name of asked.length ? asked : Object.keys(all)) {
  if (!(name in all))
    throw new Error(`unknown evidence "${name}": use ${Object.keys(all).join(", ")}`);
  await all[name as keyof typeof all]();
}
