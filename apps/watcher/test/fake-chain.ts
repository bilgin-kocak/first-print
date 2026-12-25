/**
 * An oracle and a market in memory, behind the same functions as the real
 * ones: enough of their rules to run our side of them, to lose the answer to a
 * transaction that went through, and to look its event up afterwards.
 */
import type * as Chain from "@first-print/chain";
import type { Market, Position } from "@first-print/bindings/market";
import type { PeriodState, VintageInput } from "@first-print/bindings/oracle";

type Call<T> = () => T;
type FakeMarket = Pick<Market, "state" | "answer" | "yes_pool" | "no_pool">;

export class FakeChain {
  /** Labels of the transactions that went through, in order. A hash is `tx` and its place in this list. */
  sent: string[] = [];
  /** The place of a transaction that goes through without anybody hearing of it. */
  losesAnswerTo: number | undefined;
  /** The node no longer has the events. */
  forgetful = false;
  /** How many more reads of a market come from a node that hasn't seen it settle yet. */
  behind = 0;
  /** How a market will settle. Without an entry, or before `from`, it answers NotReady. */
  outcomes = new Map<bigint, { state: Market["state"]; from?: number }>();
  markets = new Map<bigint, FakeMarket>();
  positions = new Map<string, Position>();
  periods = new Map<string, PeriodState>();
  private events: Array<{ topics: string; hash: string }> = [];
  private emitted: string[] = [];

  /** Adds a market with these stakes, given in whole units. */
  open(id: number, stakes: Array<{ user: string; yes?: bigint; no?: bigint }>): void {
    const sum = (side: "yes" | "no") => stakes.reduce((n, s) => n + (s[side] ?? 0n), 0n);
    this.markets.set(BigInt(id), { state: { tag: "Open", values: undefined }, answer: { tag: "NotAsked", values: undefined }, yes_pool: sum("yes"), no_pool: sum("no") });
    for (const { user, yes = 0n, no = 0n } of stakes) this.positions.set(`${id} ${user}`, { yes, no, claimed: false });
  }

  /** Runs a call as a transaction. One that the contract refuses is never sent. */
  submit<T>(label: string, call: Call<T>): { hash: string; result: T } {
    this.emitted = [];
    const result = call();
    const place = this.sent.push(label) - 1;
    const hash = `tx${place}`;
    this.events.push(...this.emitted.map((topics) => ({ topics, hash })));
    if (this.losesAnswerTo === place) throw new Error("socket hang up");
    return { hash, result };
  }

  find(topics: string[]): string | undefined {
    return this.forgetful ? undefined : this.events.findLast((e) => e.topics === topics.join())?.hash;
  }

  /** The functions of packages/chain that reach a network. */
  functions(actual: typeof Chain) {
    const refuse = (what: string, error: string): never => {
      throw new actual.ContractCallError(what, error);
    };
    const market = (id: bigint) => this.markets.get(id) ?? refuse("market", "MarketNotFound");
    const period = ({ series, period: p }: { series: string; period: number }) => {
      const key = `${series} ${p}`;
      if (!this.periods.has(key)) this.periods.set(key, { skipped: [], vintages: [] });
      return this.periods.get(key)!;
    };
    const topics = (name: string, ...values: unknown[]) => [name, ...values.map(String)];
    const emit = (t: string[]) => this.emitted.push(t.join());
    const claimed = ({ id, user }: { id: bigint; user: string }) => topics("claimed", id, user);
    const settled = ({ id }: { id: bigint }) => topics("settled", id);
    const proposed = (k: { series: string; period: number; label: string }) => topics("proposed", k.series, k.period, k.label);

    const marketClient = () => ({
      market: ({ id }: { id: bigint }) => () => {
        const m = market(id);
        if (m.state.tag === "Open" || this.behind === 0) return { ...m };
        this.behind--;
        return { ...m, state: { tag: "Open" } };
      },
      position: ({ id, user }: { id: bigint; user: string }) => () => ({ ...this.positions.get(`${id} ${user}`)! }),
      settle: ({ id }: { id: bigint }) => () => {
        const m = market(id);
        if (m.state.tag !== "Open") refuse("settle", "AlreadySettled");
        const out = this.outcomes.get(id);
        if (!out || Date.now() < (out.from ?? 0)) return refuse("settle", "NotReady");
        m.state = out.state;
        emit(settled({ id }));
      },
      claim: ({ id, user }: { id: bigint; user: string }) => () => {
        const p = this.positions.get(`${id} ${user}`)!;
        if (p.claimed) refuse("claim", "AlreadyClaimed");
        p.claimed = true;
        emit(claimed({ id, user }));
        const m = market(id);
        const stake = m.state.tag === "Void" ? p.yes + p.no : m.state.tag === "Resolved" && m.state.values[0].tag === "Yes" ? p.yes : p.no;
        const pool = m.state.tag === "Resolved" && m.state.values[0].tag === "Yes" ? m.yes_pool : m.no_pool;
        const amount = m.state.tag === "Void" ? stake : (stake * (m.yes_pool + m.no_pool)) / pool;
        return { unwrap: () => amount };
      },
      settledEventFilter: settled,
      claimedEventFilter: claimed,
    });
    const oracleClient = () => ({
      period: (k: { series: string; period: number }) => () => structuredClone(period(k)),
      propose: ({ series, period: p, v }: { series: string; period: number; v: VintageInput }) => () => {
        const held = period({ series, period: p }).vintages;
        if (held.some((x) => x.input.label === v.label)) refuse("propose", "LabelExists");
        held.push({ attempt: 0, challenger: null, finalizes_at: 0n, input: v, proposed_at: 0n, status: { tag: "Proposed", values: undefined } });
        emit(proposed({ series, period: p, label: v.label }));
      },
      proposedEventFilter: proposed,
    });
    const record = (label: string, hash: string) => ({ label, hash, at: "2026-12-28T12:00:00.000Z" });
    return {
      marketClient,
      oracleClient,
      read: async (_what: string, call: Call<unknown>) => call(),
      send: async (_net: unknown, label: string, call: Call<unknown>) => {
        const { hash, result } = this.submit(label, call);
        return { record: record(label, hash), result };
      },
      eventTx: async (_net: unknown, _contract: string, t: string[], label: string) => {
        const hash = this.find(t);
        return hash && record(label, hash);
      },
    };
  }
}
