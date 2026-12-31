/** Other projects on Stellar: published contracts that we use, and who could use us. */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { type ThirdPartySource, rpcServer, writeNetwork } from "@first-print/chain";
import { isoSeconds } from "@first-print/core";
import { readJson, repoRoot, writeJson } from "@first-print/watcher";
import { curl, document, json, writeFixture as write } from "../sources";
import {
  type Publishers,
  type Repository,
  type Search,
  type StellarDemand,
  toStellarDemand,
} from "../stellar-demand";

/**
 * Stellar Hedge's two contracts as its author published them on testnet. The demo and the Rust
 * tests pin their hashes.
 */
export async function contracts(): Promise<void> {
  const dir = join(repoRoot(), "fixtures/third-party/stellar-hedge");
  const source = readJson<ThirdPartySource>(join(dir, "source.json"));
  const rpc = rpcServer(writeNetwork({ WRITE_NETWORK: "testnet" }));
  const fetched = await Promise.all(
    source.contracts.map(async (c) => ({
      ...c,
      code: await rpc.getContractWasmByContractId(c.testnet_id),
    })),
  );
  for (const { file, code, sha256 } of fetched) {
    const got = createHash("sha256").update(code).digest("hex");
    if (got !== sha256)
      throw new Error(`the code published at ${file} is now ${got}, not ${sha256}`);
  }
  const license = curl(
    `${source.repo.replace("https://github.com/", "https://raw.githubusercontent.com/")}/${source.commit}/LICENSE`,
  );
  if (!license.includes("MIT License")) throw new Error("its licence isn't MIT any more");
  for (const { file, code } of fetched) writeFileSync(join(dir, file), code);
  writeFileSync(join(dir, "LICENSE"), license);
  writeJson(join(dir, "source.json"), { ...source, retrieved_at: isoSeconds() });
  console.log(
    `${source.project}: ${fetched.map((c) => `${c.file} ${c.code.length} bytes`).join(", ")}`,
  );
}

/** All that GitHub's search finds for these words, a hundred repositories to a page. */
function repositories(words: string): Search {
  const q = encodeURIComponent(words).replaceAll("%20", "+");
  const items: Repository[] = [];
  for (let page = 1; ; page++) {
    const found = json<{ total_count: number; incomplete_results: boolean; items: Repository[] }>(
      `https://api.github.com/search/repositories?q=${q}&per_page=100&page=${page}`,
    );
    if (found.incomplete_results) throw new Error(`GitHub's search for "${words}" broke off`);
    items.push(...found.items);
    if (items.length >= found.total_count || !found.items.length) break;
  }
  return { url: `https://github.com/search?q=${q}&type=repositories`, items };
}

/**
 * Who could use official figures on Stellar: the uses its foundation quoted, the government debt
 * that has tokens there, the prediction markets, weather insurance and disaster aid that people
 * publish for it, and what Chainlink's feeds give them.
 */
export async function stellar(): Promise<void> {
  const file = "markets/stellar-demand.json";
  const blog = (path: string) => {
    const url = `https://stellar.org/blog/${path}`;
    return { url, html: curl(url).toString("utf8") };
  };
  const search = (...words: string[]) =>
    words.flatMap((w) => [`stellar ${w}`, `soroban ${w}`]).map(repositories);
  const demand = toStellarDemand(
    {
      post: blog("foundation-news/department-of-commerce-posts-gdp-data-on-stellar"),
      report: await document(
        "https://blockworks.com/api/investor-report/stellar-token-holder-report-q3-2026/pdf",
      ),
      searches: {
        markets: search("prediction market"),
        relief: search("insurance", "disaster", "humanitarian"),
      },
      guide: blog(
        "developers/ways-to-read-chainlink-prices-on-stellar-data-feeds-and-data-streams",
      ),
      launch: blog(
        "foundation-news/chainlink-is-now-live-on-stellar-unleashing-a-new-wave-of-defi-innovation",
      ),
    },
    isoSeconds(),
  );
  const known = readJson<Partial<StellarDemand>>(join(repoRoot(), "fixtures", file));
  write(file, demand);
  for (const kind of ["builders", "relief"] as const) {
    const added = demand[kind].repositories.filter((r) => !known[kind]?.repositories.includes(r));
    if (added.length) console.log(`  new on GitHub, so read what they are: ${added.join(", ")}`);
  }
  const said = ({ accounts, active }: Publishers) =>
    `${accounts} accounts, ${active.accounts} of them active since ${active.since}`;
  console.log(
    `on GitHub for Stellar: prediction markets of ${said(demand.builders)}; weather insurance and disaster aid of ${said(demand.relief)}; Chainlink has ${demand.feeds.listed.length} feeds there`,
  );
  console.log(
    `${demand.debt.quarter}: tokens on Stellar for ${demand.debt.us.usd_millions} million USD of US Treasury debt and ${demand.debt.other.usd_millions} million USD of other government debt`,
  );
}
