import { DEPLOYMENTS, type Deployment } from "../src/data";

const file = DEPLOYMENTS.find((d) => d.kind === "live")!;

/**
 * The live deployment with the figures that were out by December 1, 2026. Its
 * file grows by itself when the next ones come (.github/workflows/due.yml), and
 * that must not change what a test expects.
 */
export const live: Deployment = {
  ...file,
  vintages: file.vintages.filter((v) => v.released_at < Date.UTC(2026, 11, 1) / 1000),
};
