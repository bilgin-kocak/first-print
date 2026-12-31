/**
 * Stands witness for the oracle's figures (contracts/witness): reads each one again from its
 * official document (derive), has GitHub sign what came out, and shows the contract GitHub's
 * signature. It needs none of the oracle's keys and no account of its own, so anybody can run it
 * from a repository of theirs.
 */
import {
  bytesToHex,
  claimMessage,
  claimsAudience,
  encodeClaim,
  keysAudience,
  networkId,
  readJobToken,
  utf8,
  type VintageInput,
} from "@first-print/core";
import {
  askUntil,
  fund,
  oracleClient,
  read,
  send,
  versionName,
  witnessClient,
  type Net,
  type TxRecord,
} from "@first-print/chain";
import { Keypair } from "@stellar/stellar-sdk";
import { fromContractInput } from "./attest";
import type { Pointer } from "./derive";

/** What a job can ask GitHub for. */
export interface GitHubJob {
  /** GitHub's number of the account that the repository belongs to. */
  account: bigint;
  /** GitHub's signed word on this job, for this audience. */
  token: (audience: string) => Promise<string>;
  /** The keys that GitHub signs with, by name. */
  keys: () => Promise<Map<string, Uint8Array>>;
}

/** What became of a figure. `why` says what is wrong with it. */
export interface Finding {
  figure: Pointer;
  value: bigint;
  outcome:
    | "confirmed"
    /** This account has confirmed it before. */
    | "known"
    /** An earlier version of our reader recorded it. This one can't speak for that. */
    | "older reader"
    /** The document says something else than the oracle. */
    | "differs"
    /** The document couldn't be read this time. */
    | "unread";
  why?: string;
}

/** A transaction holds one event for all its claims, which may have 16 KB. */
const AT_ONCE = 100;

const READER = "reader";

/** Every part of a claim that comes from the document, as text. */
const parts = (v: VintageInput): Record<string, string> => ({
  value: String(v.value),
  "release time": String(v.releasedAt),
  document: bytesToHex(v.docSha256),
  posting: [v.anchor.tier, bytesToHex(v.anchor.txHash), v.anchor.ledger, v.anchor.postedAt].join(),
  [READER]: bytesToHex(v.extractor),
});

/** The names of the parts in which the oracle's record isn't what the document says. */
function differences(held: VintageInput, said: VintageInput): string[] {
  const [a, b] = [parts(held), parts(said)];
  return Object.keys(a).filter((name) => a[name] !== b[name]);
}

const sameKeys = (a: Iterable<Uint8Array>, b: Iterable<Uint8Array>) => {
  const [x, y] = [a, b].map((keys) => [...keys].map(bytesToHex).sort().join());
  return x === y;
};

export async function standWitness(o: {
  net: Net;
  /** The witness contract. */
  contract: string;
  figures: readonly Pointer[];
  job: GitHubJob;
  /** What a figure's document says. */
  derive: (v: Pointer) => Promise<VintageInput>;
  log: (msg: string) => void;
}): Promise<{ findings: Finding[]; txs: TxRecord[] }> {
  const { net, contract, figures, job, derive, log } = o;
  let cfg = await read("config", witnessClient(net, contract).config());
  const oracle = oracleClient(net, cfg.oracle);
  const context = { networkId: networkId(net.passphrase), oracle: cfg.oracle };

  const findings: Finding[] = [];
  const news: Array<{ finding: Finding; claim: Uint8Array }> = [];
  for (const figure of figures) {
    const { series, period, label } = figure;
    const { vintages } = await read(versionName(figure), oracle.period({ series, period }));
    const held = vintages.findLast((x) => x.input.label === label && x.status.tag !== "Voided");
    // Thrown out after a challenge.
    if (!held) continue;
    const { attempt, input } = held;
    const runs = await read("runs", witnessClient(net, contract).runs({ series, period, label }));
    const finding: Finding = { figure, value: input.value, outcome: "known" };
    findings.push(finding);
    if (runs.some((r) => r.owner === job.account)) continue;
    try {
      const said = await derive(figure);
      const wrong = differences(fromContractInput(input), said);
      if (!wrong.length) {
        const claim = claimMessage(encodeClaim({ ...context, series, period, attempt }, said));
        finding.outcome = "confirmed";
        news.push({ finding, claim });
      } else {
        finding.outcome = wrong.every((w) => w === READER) ? "older reader" : "differs";
        finding.why = `not the same: ${wrong.join(", ")}`;
      }
    } catch (e) {
      Object.assign(finding, { outcome: "unread", why: (e as Error).message });
    }
    log(
      `${versionName(figure)} = ${input.value}: ${finding.outcome}${finding.why ? `, ${finding.why}` : ""}`,
    );
  }

  const txs: TxRecord[] = [];
  const keys = await job.keys();
  const renewal = !sameKeys(cfg.keys, keys.values());
  if (!news.length && !renewal) return { findings, txs };

  // Anybody may show the contract a token, so a new account does.
  const sender = Keypair.random();
  await fund(net, sender.publicKey());
  const witness = witnessClient(net, contract, sender);
  /** A token for this audience, and the place of its key in the contract's list. */
  const signed = async (audience: string) => {
    const token = await job.token(audience);
    const { kid, fields } = readJobToken(token);
    if (fields.job_workflow_ref !== cfg.workflow)
      throw new Error(
        `the contract wants a run of ${cfg.workflow}, and this is ${String(fields.job_workflow_ref)}`,
      );
    const modulus = keys.get(kid);
    const key = cfg.keys.findIndex((k) => modulus && bytesToHex(k) === bytesToHex(modulus));
    if (key < 0)
      throw new Error(`the contract doesn't know the key that GitHub signs with: ${kid}`);
    return { token: utf8(token), key };
  };
  if (renewal) {
    const list = [...keys.values()];
    const { record, result } = await send(
      net,
      "renew GitHub's keys",
      witness.renew({ ...(await signed(keysAudience(list))), keys: list }),
    );
    txs.push(record);
    log(`GitHub's list of keys has changed; renewed in ${record.hash}`);
    cfg = await askUntil(
      () => read("config", witness.config()),
      (c) => c.keys_from >= result.id,
    );
  }
  for (let i = 0; i < news.length; i += AT_ONCE) {
    const claims = news.slice(i, i + AT_ONCE).map((n) => n.claim);
    const { record } = await send(
      net,
      `confirm ${claims.length} figures`,
      witness.confirm({ ...(await signed(claimsAudience(claims))), claims }),
    );
    txs.push(record);
    log(`${claims.length} figures confirmed in ${record.hash}`);
  }
  return { findings, txs };
}
