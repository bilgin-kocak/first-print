/** The market contract in memory, for the tests of what a visitor can do on the page. */
import type { Keypair } from "@stellar/stellar-sdk";
import type { Market, Position, Side, State } from "@first-print/bindings/market";
import { ContractCallError } from "@first-print/chain/tx";
import type { MarketChain } from "../src/market-chain";
import { owed } from "../src/next";

/** Our stake on each side of every market. */
export const START = 500_000_000n;
export const tag = <T extends string>(t: T) => ({ tag: t, values: undefined });
export const resolved = (side: Side["tag"]): State => ({ tag: "Resolved", values: [tag(side)] });
export const nobody: Position = { yes: 0n, no: 0n, claimed: false };

/** Every market starts with our two stakes. */
export function fakeChain(over: Partial<MarketChain> = {}) {
  const calls: string[] = [];
  const markets = new Map<bigint, Market>();
  const positions = new Map<string, Position>();
  /** What the oracle has for a market once its figure is final. */
  const answers = new Map<bigint, State>();
  const at = (id: bigint) => {
    if (!markets.has(id))
      markets.set(id, {
        yes_pool: START,
        no_pool: START,
        state: tag("Open"),
        answer: tag("NotAsked"),
      } as Market);
    return markets.get(id)!;
  };
  const chain = {
    fund: async (pk: string) => void calls.push(`fund ${pk}`),
    market: async (id: bigint) => ({ ...at(id) }),
    position: async (id: bigint, pk: string) => positions.get(`${id}/${pk}`) ?? nobody,
    bet: async (kp: Keypair, id: bigint, side: Side, amount: bigint) => {
      const key = `${id}/${kp.publicKey()}`;
      const p = { ...(positions.get(key) ?? nobody) };
      const m = at(id);
      if (side.tag === "Yes") [p.yes, m.yes_pool] = [p.yes + amount, m.yes_pool + amount];
      else [p.no, m.no_pool] = [p.no + amount, m.no_pool + amount];
      positions.set(key, p);
      calls.push(`bet ${id} ${side.tag}`);
      return `t-bet-${id}`;
    },
    settle: async (_kp: Keypair, id: bigint) => {
      const state = answers.get(id);
      if (!state) throw new ContractCallError("settle", "NotReady");
      at(id).state = state;
      calls.push(`settle ${id}`);
      return `t-settle-${id}`;
    },
    claim: async (kp: Keypair, id: bigint) => {
      const key = `${id}/${kp.publicKey()}`;
      const amount = owed(at(id), positions.get(key) ?? nobody);
      positions.set(key, { ...positions.get(key)!, claimed: true });
      calls.push(`claim ${id}`);
      return { amount, tx: `t-claim-${id}` };
    },
    ...over,
  } as unknown as MarketChain;
  return { chain, calls, markets, positions, answers };
}
