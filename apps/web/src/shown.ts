/** Which deployments the two pages show. */
import { DEPLOYMENTS, type Deployment } from "./data";

/**
 * `?deployment=testnet.json` narrows both pages to one deployment file, for example your own `pnpm
 * demo` run.
 */
export function wanted(all: readonly Deployment[], search: string): readonly Deployment[] {
  const file = new URLSearchParams(search).get("deployment");
  const one = all.filter((d) => d.file === file);
  return one.length ? one : all;
}

export const SHOWN = wanted(DEPLOYMENTS, window.location.search);
