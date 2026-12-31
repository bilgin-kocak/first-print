/**
 * pnpm live <command>: deploys and runs the live testnet stack (ops/README.md). What the commands
 * do is in live/. In GitHub Actions the keys come from the FP_MASTER_SEED secret; for a local
 * rehearsal pass --allow-file-keys with FP_KEYS_DIR, FP_DEPLOYMENT and FP_CAPTURE_DIR set to
 * scratch locations. Every id and hash this writes comes from a submitted transaction.
 */
import { Command } from "commander";
import { DEFAULT_HORIZON } from "@first-print/core";
import { WEATHER_PATH } from "./docs/format";
import type { Opts } from "./live/context";
import * as contracts from "./live/contracts";
import * as figures from "./live/figures";
import * as markets from "./live/markets";
import * as passes from "./live/passes";
import { WATCH, done, watch, type WatchOpts } from "./live/watch";
import { SCHEDULE_PATH } from "./next-markets";
import { trace } from "./trace";

const program = new Command("live")
  .description("Deploy and operate the live First Print stack on testnet")
  .option(
    "--deployment <path>",
    "deployment file",
    process.env.FP_DEPLOYMENT ?? "deployments/testnet-live.json",
  )
  .option("--allow-file-keys", "use FP_KEYS_DIR keys instead of FP_MASTER_SEED (rehearsals only)")
  .option(
    "--horizon <url>",
    "mainnet Horizon, for checking Commerce postings",
    process.env.HORIZON_PUBNET_URL ?? DEFAULT_HORIZON.pubnet,
  );

const run = (fn: (o: Opts) => Promise<void>) => async () => fn(program.opts<Opts>());

program
  .command("accounts")
  .description("create and fund the role accounts")
  .action(run(contracts.accounts));
program
  .command("deploy")
  .description("upload wasm, deploy oracle and market, register series")
  .action(run(contracts.deploy));
program
  .command("propose")
  .description("hash, match, verify on mainnet, extract, attest and propose BEA PDFs")
  .argument("[pdfs...]", "PDF paths", figures.LIVE_PDFS)
  .action(async (pdfs: string[]) => figures.propose(program.opts<Opts>(), pdfs));
program
  .command("feed")
  .description("deploy the price feed that shows the oracle's GDP series")
  .action(run(contracts.feed));
program
  .command("cover")
  .description(
    "deploy the revision cover contract, then sell and settle one offer on June 2025's jobs figure; safe to rerun",
  )
  .action(run(contracts.cover));
program
  .command("prices")
  .description("register the PCE price series and propose it from the same BEA PDFs; safe to rerun")
  .action(run(figures.prices));
program
  .command("labor")
  .description(
    "propose the committed versions of June 2025's jobs figure, attested-only; safe to rerun",
  )
  .action(run(figures.labor));
program
  .command("storm")
  .description(
    "register the hurricane series and propose the committed versions, attested-only; safe to rerun",
  )
  .action(run(figures.storm));
program
  .command("aid")
  .description(
    "deploy the aid contract, then open and pay storm aid on the hurricanes' figures; safe to rerun",
  )
  .action(run(contracts.aid));
program
  .command("open-market")
  .description("create the THIRD market and place the two bets")
  .action(run(markets.openThird));
const scheduled =
  (fn: (o: Opts, schedule: string) => Promise<void>) => async (c: { schedule: string }) =>
    fn(program.opts<Opts>(), c.schedule);
program
  .command("next")
  .description(
    "open the markets on the next official figures, with equal starting stakes; safe to rerun",
  )
  .option("--schedule <path>", "release times of the figures", SCHEDULE_PATH)
  .action(scheduled(markets.next));
program
  .command("cover-next")
  .description(
    "record November 2026's jobs figure and offer cover on it until it is revised; safe to rerun",
  )
  .option("--schedule <path>", "release times of the figures", SCHEDULE_PATH)
  .action(scheduled(markets.coverNext));
program
  .command("due")
  .description(
    "record the scheduled figures that are out, then settle what can be settled; one pass, safe to rerun",
  )
  .option("--schedule <path>", "release times of the figures", SCHEDULE_PATH)
  .action(scheduled(passes.due));
const onWeather =
  (fn: (o: Opts, path: string) => Promise<void>) => async (c: { weatherDeployment: string }) =>
    fn(program.opts<Opts>(), c.weatherDeployment);
program
  .command("houston")
  .description(
    "register Houston's daily high and propose the committed versions of July 4, 2026, attested-only; safe to rerun",
  )
  .option("--weather-deployment <path>", "deployment file of the weather", WEATHER_PATH)
  .action(onWeather(figures.houston));
program
  .command("paris")
  .description(
    "register Paris's daily high and propose both numbers for April 6 and April 15, 2026, attested-only; safe to rerun",
  )
  .option("--weather-deployment <path>", "deployment file of the weather", WEATHER_PATH)
  .action(onWeather(figures.paris));
program
  .command("paris-bets")
  .description("open a bet on each of those days and settle it on both numbers; safe to rerun")
  .option("--weather-deployment <path>", "deployment file of the weather", WEATHER_PATH)
  .action(onWeather(markets.parisBets));
program
  .command("weather")
  .description(
    "record New York's daily highs, settle the markets on them and open the next ones; one pass, safe to rerun",
  )
  .option("--weather-deployment <path>", "deployment file of the weather", WEATHER_PATH)
  .action(onWeather(passes.weather));
program
  .command("bootstrap")
  .description("accounts, deploy, propose the posted releases, open the market; safe to rerun")
  .action(
    run(async (o) => {
      await contracts.accounts(o);
      await contracts.deploy(o);
      await figures.propose(o, figures.LIVE_PDFS);
      await markets.openThird(o);
      await markets.status(o);
    }),
  );
program
  .command("skip")
  .description(
    "tell the oracle that a release will never come, for example US_REAL_GDP_SAAR 20264 ADV; safe to rerun",
  )
  .argument("<series>")
  .argument("<period>")
  .argument("<label>")
  .action(async (series: string, period: string, label: string) =>
    figures.skip(program.opts<Opts>(), { series, period: Number(period), label }),
  );
program
  .command("rule")
  .description(
    "rule on a challenged figure, for example US_REAL_GDP_SAAR 20264 ADV keep; safe to rerun",
  )
  .argument("<series>")
  .argument("<period>")
  .argument("<label>")
  .argument("<ruling>", "keep: the figure is final; void: it is thrown out")
  .action(async (series: string, period: string, label: string, ruling: string) =>
    figures.rule(program.opts<Opts>(), { series, period: Number(period), label }, ruling),
  );
program
  .command("status")
  .description("read contracts, markets, and the versions that open markets wait for")
  .action(run(markets.status));
program
  .command("settle")
  .description("settle the recorded markets once final and claim for the winners")
  .option("--wait-until <iso>", "keep retrying NotReady until this time")
  .action(async (c: { waitUntil?: string }) =>
    markets.settle(program.opts<Opts>(), c.waitUntil ? Date.parse(c.waitUntil) : undefined),
  );
program
  .command("watch")
  .description("poll Commerce postings and propose matching BEA GDP releases (SPEC §6.2)")
  .option("--since <iso>", "ignore postings before this time", WATCH.since)
  .option("--from <iso>", "start polling at", WATCH.from)
  .option("--until <iso>", "end of the watch window", WATCH.until)
  .option("--deadline <iso>", "stop this process by (one Actions job)")
  .option("--interval <seconds>", "polling interval", "60")
  .option(
    "--settle",
    "settle the market and claim, once the THIRD record is final or the market's deadline passes",
  )
  .action(async (w: WatchOpts) => watch(program.opts<Opts>(), w));
program
  .command("done")
  .description("exit 0 if a watch run would have nothing to do, 1 if something is still open")
  .option("--until <iso>", "end of the watch window", WATCH.until)
  .action((c: { until: string }) => done(program.opts<Opts>(), c.until));

program.parseAsync().catch((e: unknown) => {
  console.error(trace(e));
  process.exit(1);
});
