/** GitHub's signature over the two Paris numbers, taken from the ledger and checked by the browser. */
import { useEffect, useRef, useState } from "react";
import { GITHUB_KEYS_URL } from "@first-print/core";
import { useAction } from "../action";
import { REPO_URL, explorer } from "../config";
import type { Deployment } from "../data";
import { day, utc } from "../format";
import { EVENING_DAY, RECORDED, REPORTED, celsius } from "../paris";
import {
  checkSigned,
  holds,
  signedNetwork,
  type Signed as Found,
  type SignedNetwork,
} from "../signed";
import { follow } from "./RunSteps";
import { Button, Checks, Ext, Hash } from "./ui";

const THE_DAY = day(EVENING_DAY);

/** What has to be true, as questions, until the browser has looked. */
const questions = (lie: bigint) =>
  [
    "Did GitHub sign it?",
    "Which code did GitHub run?",
    "How many numbers does the signature cover?",
    `Is ${celsius(REPORTED.value)} one of them?`,
    `Is ${celsius(RECORDED.value)} one of them?`,
    `Is ${celsius(lie)} one of them?`,
  ].map((check) => ({ check }));

/** The answers. `file` is the code that the witness wants to have run, at `commit`. */
function answers(found: Found, file: string, commit: string) {
  const { REPORTS, RECORD } = found.figures;
  return [
    {
      ok: found.genuine,
      check: found.genuine ? "GitHub signed it" : "This isn’t GitHub’s signature",
      detail: (
        <>
          Your browser checked the signature with the public key that the witness holds.{" "}
          <Ext href={GITHUB_KEYS_URL}>GitHub’s own list</Ext> calls that key{" "}
          <code>{found.kid}</code>.
        </>
      ),
    },
    {
      ok: found.ourCode,
      check: found.ourCode ? "GitHub ran our public code" : "GitHub ran some other code",
      detail: (
        <>
          <Ext href={`${REPO_URL}/blob/${commit}/${file}`}>
            {file.split("/").pop()} at commit {commit.slice(0, 7)}
          </Ext>{" "}
          is what it has to be, on a machine of GitHub’s. This was{" "}
          <Ext href={`https://github.com/${found.repository}/actions/runs/${found.run}`}>
            a run of {found.repository}
          </Ext>{" "}
          on {utc(found.at)}.
        </>
      ),
    },
    {
      ok: found.covered,
      check: found.covered
        ? `The signature covers ${found.count} numbers`
        : "The signature is for another list",
      detail: "It has one hash over the whole list, so nobody can add a number later.",
    },
    ...(
      [
        [REPORTS, true, `The airport’s highest report on ${THE_DAY}`],
        [RECORD, true, "The official record of that day"],
        [found.lie, false, `The airport’s line with ${celsius(found.lie.value)} in it`],
      ] as const
    ).map(([figure, wanted, what]) => ({
      ok: figure.listed === wanted,
      check: `${celsius(figure.value)} ${figure.listed ? "is one of them" : "isn’t one of them"}`,
      detail: (
        <>
          {what}: <Hash value={figure.hash} />
        </>
      ),
    })),
  ];
}

export function Signed({
  deployment,
  lie,
  networkFor = signedNetwork,
}: {
  deployment: Deployment;
  /** The temperature that the visitor made up, in tenths of a degree. */
  lie: bigint;
  /** Tests pass a ledger in memory. */
  networkFor?: (d: Deployment) => SignedNetwork;
}) {
  const [found, setFound] = useState<Found>();
  const { busy, failed, run } = useAction();
  const action = useRef<HTMLParagraphElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // The answers take more room than the questions did, so this waits for them.
  useEffect(() => {
    if (found) follow(action.current, list.current);
  }, [found]);
  const [path, commit] = deployment.contracts.witness?.workflow.split("@") ?? [];
  if (!path || !commit || !deployment.confirmations?.length) return null;
  const file = path.split("/").slice(2).join("/");
  const both = `${celsius(REPORTED.value)} and ${celsius(RECORDED.value)}`;

  const check = () =>
    run(async () => {
      const now = await checkSigned(networkFor(deployment), lie);
      setFound(now);
      return now ? undefined : "None of the runs that this page knows has read both numbers.";
    }, "The network didn’t answer. Try again.");

  return (
    <div className="signed" id="signed">
      <div className="signed-ask">
        <h3>What GitHub signed for {both}</h3>
        <p>
          GitHub signs hashes, so nobody can read a temperature in its signature. Your browser can
          still find both numbers: it takes the signed list from the ledger, checks the signature,
          and looks for their hashes.
        </p>
        <p className="signed-go" ref={action}>
          <Button off={busy} onClick={() => void check()}>
            {busy ? "Checking…" : found ? "Check it again" : "Check GitHub’s signature"}
          </Button>
        </p>
        <div role="status">
          {failed && <p>{failed}</p>}
          {found && (
            <p>
              <strong>
                {holds(found)
                  ? `GitHub’s signature covers ${both}, and not ${celsius(found.lie.value)}.`
                  : "This doesn’t add up. The list shows what failed."}
              </strong>
            </p>
          )}
        </div>
      </div>
      <div className="signed-found" ref={list}>
        <Checks checks={found ? answers(found, file, commit) : questions(lie)} />
        {found && (
          <p className="links">
            <Ext href={explorer(deployment).tx(found.tx)}>The transaction that brought it</Ext>
          </p>
        )}
      </div>
    </div>
  );
}
