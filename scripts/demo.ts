/**
 * pnpm demo: the story of SPEC §2 in one command, on a fresh deployment.
 * Below is the order in which it happens; the chapters are in scripts/demo/.
 * docs/DEMO.md refers to the numbers that they print.
 *
 * WRITE_NETWORK is testnet, or local for `pnpm demo:local`. The run writes
 * deployments/<network>.json as it goes.
 */
import { askAboutGrowth, askAboutJobs, summary, verify } from "./demo/answers";
import {
  betLate,
  editDocument,
  overwriteFigure,
  signWithOneKey,
  voidFinalFigure,
} from "./demo/attempts";
import {
  commerceAccount,
  deploy,
  issueNotesAndSwap,
  openCancelledQuestion,
  openMarkets,
  openStellarHedge,
  sellCover,
} from "./demo/bets";
import { startDemo } from "./demo/context";
import {
  proposeAndChallenge,
  proposeEstimates,
  proposePayrolls,
  proposeReplacement,
} from "./demo/figures";
import {
  payCover,
  payNotesAndSwap,
  refundCancelled,
  refundChallenged,
  settleMarkets,
  settleStellarHedge,
} from "./demo/payouts";

const d = startDemo();

// Everything is agreed while no figure is on chain.
await commerceAccount(d);
await deploy(d);
await openMarkets(d);
await issueNotesAndSwap(d);
await openCancelledQuestion(d);
await openStellarHedge(d);
await sellCover(d);

// The figures come in, and with them the attempts to cheat.
await editDocument(d);
await proposeAndChallenge(d);
await proposeEstimates(d);
await proposeReplacement(d);
await proposePayrolls(d);
await refundCancelled(d);
await overwriteFigure(d);
await signWithOneKey(d);
await betLate(d);

// The figures are final: everyone is paid what they say.
await settleMarkets(d);
await voidFinalFigure(d);
await payNotesAndSwap(d);
await settleStellarHedge(d);
await askAboutGrowth(d);
await askAboutJobs(d);
await payCover(d);
await refundChallenged(d);
await verify(d);
summary(d);
