import type { Aid, Outcome } from "@first-print/bindings/aid";
import { ContractCallError } from "@first-print/chain/tx";
import type { AidChain } from "../src/aid-chain";

type Terms = Aid["terms"];

/**
 * The contract that settles one bet both ways, in memory. It decides about each of the `numbers`,
 * by their labels, from the terms, as the real one does.
 */
export function bothWays(
  numbers: Readonly<Record<string, bigint>>,
  over: (c: AidChain) => Partial<AidChain> = () => ({}),
) {
  const calls: string[] = [];
  let terms: Terms | undefined;
  let outcomes: Outcome[] = [];
  const unused = async () => Promise.reject(new Error("the bet doesn't need this"));
  const chain: AidChain = {
    oracle: "CORACLE",
    tokens: { USDC: "CUSDC", XLM: "CXLM" },
    ledgerTime: async () => 1_000,
    finalLabels: unused,
    fund: async () => void calls.push("fund"),
    prepare: unused,
    open: async (_kp, t) => {
      calls.push("open");
      terms = t;
      outcomes = t.parts.map(() => ({ tag: "Waiting", values: undefined }));
      return { id: 9n, tx: "t-open" };
    },
    pay: async () => {
      if (outcomes.every((o) => o.tag !== "Waiting"))
        throw new ContractCallError("pay", "NothingLeft");
      calls.push("pay");
      outcomes = terms!.parts.map(({ on, threshold }) => ({
        tag: numbers[String(on[0]!.values)]! >= threshold ? "Paid" : "Returned",
        values: undefined,
      }));
      return { outcomes, tx: "t-pay" };
    },
    outcomes: async () => outcomes,
    received: unused,
    transfers: async () =>
      outcomes.map((o, i) => ({
        from: "CAID",
        to: o.tag === "Paid" ? terms!.people[0]! : terms!.fund,
        amount: String(terms!.parts[i]!.amount / 10_000_000n),
        asset: "XLM",
      })),
    fee: unused,
    sleep: async () => {},
  };
  Object.assign(chain, over({ ...chain }));
  return { chain, calls, terms: () => terms! };
}
