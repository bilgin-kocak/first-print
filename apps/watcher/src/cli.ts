#!/usr/bin/env -S npx tsx
import { readFileSync } from "node:fs";
import { Command } from "commander";
import { DEFAULT_HORIZON, EXPLORER, classifyTransaction } from "@first-print/core";
import { extractGdpFromPdf } from "@first-print/core/extract";
import { triedLines } from "./bea";
import { fetchTransaction } from "./horizon";
import { HttpError } from "./http";
import { matchMemo } from "./match";
import { runScan } from "./scan";
import { paths, readJson, type PostingsFile } from "./fixtures";

const log = (...args: unknown[]) => console.log(new Date().toISOString(), ...args);

const program = new Command()
  .name("fp-watcher")
  .description("First Print watcher: Commerce postings -> BEA PDF -> hash match -> extraction");

program
  .command("scan")
  .description("Scan the Commerce account on mainnet Horizon and write fixtures/commerce/postings.json")
  .option("--horizon <url>", "Horizon URL", process.env.HORIZON_PUBNET_URL ?? DEFAULT_HORIZON.pubnet)
  .option("--out <path>", "output file (default fixtures/commerce/postings.json)")
  .option("--sample", "also write fixtures/commerce/horizon-sample.json")
  .action(async (o: { horizon: string; out?: string; sample?: boolean }) => {
    const { file, result } = await runScan({
      horizon: o.horizon,
      out: o.out,
      sampleOut: o.sample ? paths().horizonSample : undefined,
    });
    log(`scanned ${o.horizon}: ${file.postings.length} official postings`);
    for (const p of file.postings) {
      console.log(`  ${p.posted_at}  ledger ${p.ledger}  ${p.memo_hex}  [${p.data_source}]  ${p.tx_hash}`);
    }
    console.log(`  rejected: ${JSON.stringify(result.rejected)}`);
    const sc = file.sequence_check;
    console.log(
      `  account-sourced sequences in window: ${sc.first_seen} .. ${sc.last_seen}, gaps: ${sc.gaps.length}, ` +
        `last = account sequence: ${sc.last_equals_account_sequence}`,
    );
    if (sc.gaps.length > 0 || !sc.last_equals_account_sequence) process.exitCode = 1;
  });

program
  .command("match")
  .description("Find the BEA PDF whose SHA-256 equals a posting's memo (by memo hex or Commerce tx hash)")
  .argument("<memoOrTx>", "64-hex memo, or a Commerce transaction hash (looked up on Horizon)")
  .option("--online", "search bea.gov if no fixture matches")
  .option("--horizon <url>", "Horizon URL", process.env.HORIZON_PUBNET_URL ?? DEFAULT_HORIZON.pubnet)
  .action(async (arg: string, o: { online?: boolean; horizon: string }) => {
    let memo = arg.toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(memo)) throw new Error("expected 64 hex characters");
    const known = readJson<PostingsFile>(paths().postings).postings.find((p) => p.tx_hash === memo);
    if (known) {
      log(`posting ${known.tx_hash} (${known.data_source}, from postings.json) memo ${known.memo_hex}`);
      memo = known.memo_hex;
    } else try {
      const { tx, ops } = await fetchTransaction(o.horizon, memo);
      const c = classifyTransaction(tx, ops);
      if (!c.official) throw new Error(`transaction is not an official posting: ${c.reason}`);
      log(`posting ${EXPLORER.pubnetTx(tx.hash)} memo ${c.posting.memo_hex}`);
      memo = c.posting.memo_hex;
    } catch (e) {
      if (!(e instanceof HttpError && e.status === 404)) throw e;
      log("not a transaction hash on Horizon; treating the argument as a memo");
    }
    const r = await matchMemo(memo, { online: o.online });
    if (!r.matched) {
      log(`NO MATCH: ${r.reason}${triedLines(r.tried)}`);
      process.exitCode = 1;
      return;
    }
    log(r.source === "fixture" ? `match: fixture ${r.entry.file} (${r.entry.url})` : `match: ${r.pdf.url}`);
  });

program
  .command("extract")
  .description("Extract the GDP headline from a BEA PDF (refuses on any ambiguity)")
  .argument("<pdf>", "path to the PDF")
  .action(async (file: string) => {
    const r = await extractGdpFromPdf(new Uint8Array(readFileSync(file)));
    if (!r.ok) {
      log(`REFUSED: ${r.reason}`);
      process.exitCode = 1;
      return;
    }
    console.log(JSON.stringify(r.extraction, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
  });

program.parseAsync().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
