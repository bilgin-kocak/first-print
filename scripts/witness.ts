/**
 * The program of .github/workflows/witness.yml. It reads the figures of one oracle again from their
 * official documents, has GitHub sign what came out, and shows that to the witness contract in
 * CONTRACT (contracts/witness).
 *
 * It takes nothing from its caller but that address. The deployment files on main only say where
 * the documents are: apps/watcher/src/derive.ts refuses any address that isn't the agency's.
 */
import { appendFileSync } from "node:fs";
import {
  read,
  versionName,
  witnessClient,
  writeNetwork,
  type Deployment,
} from "@first-print/chain";
import { DEFAULT_HORIZON, GITHUB_KEYS_URL, signingKeys, type KeyList } from "@first-print/core";
import {
  HttpError,
  deriveVintage,
  fetchJson,
  standWitness,
  type Finding,
  type GitHubJob,
  type Pointer,
} from "@first-print/watcher";
import { StrKey } from "@stellar/stellar-sdk";

const MAIN = "https://raw.githubusercontent.com/bilgin-kocak/first-print/main/deployments";
const FILES = ["testnet-live", "testnet-weather", "testnet-open", "testnet"];

function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} isn't set. This program runs in witness.yml on GitHub.`);
  return value;
}

const job: GitHubJob = {
  account: BigInt(setting("GITHUB_REPOSITORY_OWNER_ID")),
  token: async (audience) => {
    const url = `${setting("ACTIONS_ID_TOKEN_REQUEST_URL")}&audience=${encodeURIComponent(audience)}`;
    const headers = { Authorization: `Bearer ${setting("ACTIONS_ID_TOKEN_REQUEST_TOKEN")}` };
    return (await fetchJson<{ value: string }>(url, { headers })).value;
  },
  keys: async () => signingKeys(await fetchJson<KeyList>(GITHUB_KEYS_URL)),
};

/** What the deployment files on main say about this oracle's figures. */
async function recorded(oracle: string): Promise<Pointer[]> {
  const figures = new Map<string, Pointer>();
  for (const name of FILES) {
    try {
      const file = await fetchJson<Deployment>(`${MAIN}/${name}.json`);
      if (file.contracts?.oracle?.id !== oracle) continue;
      for (const v of file.vintages) figures.set(versionName(v), v);
    } catch (e) {
      if (!(e instanceof HttpError && e.status === 404)) throw e;
    }
  }
  return [...figures.values()];
}

const cell = (text: string) => text.replaceAll("|", "\\|").replaceAll("\n", " ");
const row = ({ figure, value, outcome, why }: Finding) =>
  `| ${versionName(figure)} | ${value} | [document](${figure.source_url}) | ${outcome}${why ? `: ${cell(why)}` : ""} |`;

const contract = setting("CONTRACT");
if (!StrKey.isValidContract(contract)) throw new Error("CONTRACT isn't a contract's address");
const net = writeNetwork();
const { oracle } = await read("config", witnessClient(net, contract).config());
const figures = await recorded(oracle);
console.log(`${figures.length} figures of oracle ${oracle}, for witness ${contract}`);
const { findings, txs } = await standWitness({
  net,
  contract,
  figures,
  job,
  derive: (v) => deriveVintage(v, { horizon: DEFAULT_HORIZON.pubnet }),
  log: (line) => console.log(line),
});

const count = (outcome: Finding["outcome"]) => findings.filter((f) => f.outcome === outcome).length;
const total = `${count("confirmed")} figures confirmed, ${count("known")} were already. ${count("unread")} couldn't be read, ${count("differs")} differ from their document.`;
console.log(total);
appendFileSync(
  setting("GITHUB_STEP_SUMMARY"),
  [
    `Witness contract [\`${contract}\`](${net.explorerContract(contract)}). ${total}`,
    ...txs.map((t) => `- [${t.label}](${t.explorer})`),
    "",
    "| Figure | Value on the oracle | Read again in | Result |",
    "|---|---|---|---|",
    ...findings.map(row),
    "",
  ].join("\n"),
);
for (const f of findings.filter((x) => x.outcome === "unread"))
  console.log(`::warning::${versionName(f.figure)} couldn't be read: ${f.why}`);
// Next time the document may be there. One that says something else is for people to look at.
if (count("differs")) process.exitCode = 1;
