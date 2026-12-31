/**
 * An oracle, a market, cover and aid in memory, behind the same functions as the
 * real ones: enough of their rules to run our side of them, to lose the answer to a
 * transaction that went through, and to look its event up afterwards.
 */
import type { Aid, Outcome as AidOutcome, Terms as AidTerms } from "@first-print/bindings/aid";
import type { Cover, Offer, Terms as CoverTerms } from "@first-print/bindings/cover";
import type { Market, Position, Side, Terms } from "@first-print/bindings/market";
import type { PeriodState, Policy, Resolution, VintageInput } from "@first-print/bindings/oracle";
import { policyText } from "../src/records";
import type { ContractCallError } from "../src/tx";

type Call<T> = () => T;

export class FakeChain {
  /**
   * Labels of the transactions that went through, in order. A hash is `tx` and its place in this
   * list.
   */
  sent: string[] = [];
  /** The place of a transaction that goes through without anybody hearing of it. */
  losesAnswerTo: number | undefined;
  /** The node no longer has the events. */
  forgetful = false;
  /** How many more reads of a market come from a node that hasn't seen it settle yet. */
  behind = 0;
  /** How a market will settle. Without an entry, or before `from`, it answers NotReady. */
  outcomes = new Map<bigint, { state: Market["state"]; from?: number }>();
  markets = new Map<bigint, Market>();
  positions = new Map<string, Position>();
  offers: Offer[] = [];
  covers = new Map<string, Cover>();
  /** How every offer of cover will settle. */
  coverOutcome: "Changed" | "Stood" | "Refund" = "Changed";
  /** Offers that the contract doesn't settle, with what it says instead. */
  refusesToSettle = new Map<bigint, string>();
  aids: Aid[] = [];
  /** What the figures decide by now for the parts of any aid. */
  decides: Array<AidOutcome["tag"]> = [];
  periods = new Map<string, PeriodState>();
  /** The registered series, with their units, scales and labels. */
  series = new Map<string, { unit: string; scale: number; labels: string[] }>();
  /** The oracle's answers by policy, such as `Label(SECOND)`. Without one it is Pending. */
  answers = new Map<string, Resolution>();
  private events: Array<{ topics: string; hash: string }> = [];
  private emitted: string[] = [];

  /** Adds a market with these stakes. */
  open(
    id: number,
    stakes: Array<{ user: string; yes?: bigint; no?: bigint }>,
    by = "somebody",
    terms = {} as Terms,
  ): void {
    const sum = (side: "yes" | "no") => stakes.reduce((n, s) => n + (s[side] ?? 0n), 0n);
    const fresh = {
      state: { tag: "Open", values: undefined },
      answer: { tag: "NotAsked", values: undefined },
      settled_at: 0n,
    } as const;
    this.markets.set(BigInt(id), {
      ...fresh,
      creator: by,
      terms,
      yes_pool: sum("yes"),
      no_pool: sum("no"),
    });
    for (const { user, yes = 0n, no = 0n } of stakes)
      this.positions.set(`${id} ${user}`, { yes, no, claimed: false });
  }

  /** Somebody challenges a version that was proposed. */
  challenge(v: { series: string; period: number; label: string }, by = "somebody"): void {
    const { vintages } = this.periods.get(`${v.series} ${v.period}`)!;
    const last = vintages.findLast((x) => x.input.label === v.label)!;
    Object.assign(last, { status: { tag: "Disputed", values: undefined }, challenger: by });
  }

  /** Forgets everything that happened. */
  reset(): void {
    Object.assign(this, new FakeChain());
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
    return this.forgetful
      ? undefined
      : this.events.findLast((e) => e.topics === topics.join())?.hash;
  }

  /** The functions of packages/chain that reach a network. A refusal is thrown as `CallError`. */
  functions(CallError: typeof ContractCallError) {
    const refuse = (what: string, error: string): never => {
      throw new CallError(what, error);
    };
    const market = (id: bigint) => this.markets.get(id) ?? refuse("market", "MarketNotFound");
    const position = (id: bigint, user: string) =>
      this.positions.get(`${id} ${user}`) ?? { yes: 0n, no: 0n, claimed: false };
    const period = ({ series, period: p }: { series: string; period: number }) => {
      const key = `${series} ${p}`;
      if (!this.periods.has(key)) this.periods.set(key, { skipped: [], vintages: [] });
      return this.periods.get(key)!;
    };
    const topics = (name: string, ...values: unknown[]) => [name, ...values.map(String)];
    const emit = (t: string[]) => this.emitted.push(t.join());
    type Who = { id: bigint; user: string };
    const created = ({ id }: { id: bigint }) => topics("created", id);
    const bet = ({ id, user }: Who) => topics("bet", id, user);
    const claimed = ({ id, user }: Who) => topics("claimed", id, user);
    const settled = ({ id }: { id: bigint }) => topics("settled", id);
    type Version = { series: string; period: number; label: string };
    const about = (event: string) => (k: Version) => topics(event, k.series, k.period, k.label);
    const proposed = about("proposed");
    const skipped = about("skipped");
    const ruled = about("ruled");

    const marketClient = () => ({
      market_count: () => () => BigInt(this.markets.size),
      create:
        ({ creator, terms }: { creator: string; terms: Terms }) =>
        () => {
          const id = BigInt(this.markets.size);
          this.open(Number(id), [], creator, terms);
          emit(created({ id }));
          return id;
        },
      bet:
        ({ id, user, side, amount }: Who & { side: Side; amount: bigint }) =>
        () => {
          const m = market(id);
          const p = position(id, user);
          const [stake, pool] =
            side.tag === "Yes" ? (["yes", "yes_pool"] as const) : (["no", "no_pool"] as const);
          this.positions.set(`${id} ${user}`, { ...p, [stake]: p[stake] + amount });
          m[pool] += amount;
          emit(bet({ id, user }));
        },
      market:
        ({ id }: { id: bigint }) =>
        () => {
          const m = market(id);
          if (m.state.tag === "Open" || this.behind === 0) return { ...m };
          this.behind--;
          return { ...m, state: { tag: "Open" } };
        },
      position:
        ({ id, user }: Who) =>
        () => ({ ...position(id, user) }),
      settle:
        ({ id }: { id: bigint }) =>
        () => {
          const m = market(id);
          if (m.state.tag !== "Open") refuse("settle", "AlreadySettled");
          const out = this.outcomes.get(id);
          if (!out || Date.now() < (out.from ?? 0)) return refuse("settle", "NotReady");
          m.state = out.state;
          emit(settled({ id }));
        },
      claim:
        ({ id, user }: Who) =>
        () => {
          const p = position(id, user);
          if (p.claimed) refuse("claim", "AlreadyClaimed");
          this.positions.set(`${id} ${user}`, { ...p, claimed: true });
          emit(claimed({ id, user }));
          const m = market(id);
          const stake =
            m.state.tag === "Void"
              ? p.yes + p.no
              : m.state.tag === "Resolved" && m.state.values[0].tag === "Yes"
                ? p.yes
                : p.no;
          const pool =
            m.state.tag === "Resolved" && m.state.values[0].tag === "Yes" ? m.yes_pool : m.no_pool;
          return m.state.tag === "Void" ? stake : (stake * (m.yes_pool + m.no_pool)) / pool;
        },
      createdEventFilter: created,
      betEventFilter: bet,
      settledEventFilter: settled,
      claimedEventFilter: claimed,
    });
    const oracleClient = () => ({
      series:
        ({ id }: { id: string }) =>
        () =>
          this.series.get(id) ?? refuse("series", "SeriesUnknown"),
      register_series:
        (s: { series: string; unit: string; scale: number; labels: string[] }) => () => {
          if (this.series.has(s.series)) refuse("register_series", "SeriesExists");
          this.series.set(s.series, { unit: s.unit, scale: s.scale, labels: s.labels });
        },
      resolve:
        ({ policy }: { policy: Policy }) =>
        () =>
          this.answers.get(policyText(policy)) ?? { tag: "Pending", values: undefined },
      period: (k: { series: string; period: number }) => () => structuredClone(period(k)),
      propose:
        ({ series, period: p, v }: { series: string; period: number; v: VintageInput }) =>
        () => {
          const held = period({ series, period: p }).vintages;
          const versions = held.filter((x) => x.input.label === v.label);
          if (versions.some((x) => x.status.tag !== "Voided")) refuse("propose", "LabelExists");
          held.push({
            attempt: versions.length,
            challenger: null,
            finalizes_at: 0n,
            input: v,
            proposed_at: 0n,
            status: { tag: "Proposed", values: undefined },
          });
          emit(proposed({ series, period: p, label: v.label }));
        },
      skip_label: (k: Version) => () => {
        const { skipped: labels } = period(k);
        if (labels.includes(k.label)) refuse("skip_label", "LabelSkipped");
        labels.push(k.label);
        emit(skipped(k));
      },
      resolve_dispute:
        ({ keep, ...k }: Version & { keep: boolean }) =>
        () => {
          const v = period(k).vintages.find(
            (x) => x.input.label === k.label && x.status.tag === "Disputed",
          );
          if (!v) return refuse("resolve_dispute", "NotDisputed");
          v.status = { tag: keep ? "Final" : "Voided", values: undefined };
          emit(ruled(k));
        },
      proposedEventFilter: proposed,
      skippedEventFilter: skipped,
      disputeResolvedEventFilter: ruled,
    });
    type Bought = { id: bigint; buyer: string };
    const offer = (id: bigint) => this.offers[Number(id)] ?? refuse("offer", "OfferUnknown");
    const cover = ({ id, buyer }: Bought) =>
      this.covers.get(`${id} ${buyer}`) ?? { amount: 0n, premium: 0n, paid: false };
    const opened = ({ id }: { id: bigint }) => topics("opened", id);
    const bought = ({ id }: { id: bigint }) => topics("bought", id);
    const coverClient = () => ({
      open:
        ({ terms }: { terms: CoverTerms }) =>
        () => {
          const outcome = { tag: "Open", values: undefined } as const;
          this.offers.push({ terms, sold: 0n, premiums: 0n, outcome, writer_paid: false });
          const id = BigInt(this.offers.length - 1);
          emit(opened({ id }));
          return id;
        },
      buy:
        ({ id, buyer, amount }: Bought & { amount: bigint }) =>
        () => {
          const o = offer(id);
          if (o.sold + amount > o.terms.limit) refuse("buy", "SoldOut");
          const premium = (amount * o.terms.price_bps) / 10_000n;
          o.sold += amount;
          o.premiums += premium;
          this.covers.set(`${id} ${buyer}`, { amount, premium, paid: false });
          emit(bought({ id }));
          return premium;
        },
      settle:
        ({ id }: { id: bigint }) =>
        () => {
          const o = offer(id);
          if (o.outcome.tag !== "Open") refuse("settle", "AlreadySettled");
          const no = this.refusesToSettle.get(id);
          if (no) refuse("settle", no);
          o.outcome = { tag: this.coverOutcome, values: undefined };
          emit(settled({ id }));
          return o.outcome;
        },
      pay_buyer: (who: Bought) => () => {
        const [c, { tag }] = [cover(who), offer(who.id).outcome];
        const owed = tag === "Changed" ? c.amount : tag === "Refund" ? c.premium : 0n;
        if (c.paid || owed === 0n) refuse("pay_buyer", "NothingToPay");
        this.covers.set(`${who.id} ${who.buyer}`, { ...c, paid: true });
        return owed;
      },
      pay_writer:
        ({ id }: { id: bigint }) =>
        () => {
          const o = offer(id);
          if (o.writer_paid) refuse("pay_writer", "NothingToPay");
          o.writer_paid = true;
          if (o.outcome.tag === "Refund") return o.terms.limit;
          return o.terms.limit + o.premiums - (o.outcome.tag === "Changed" ? o.sold : 0n);
        },
      offer:
        ({ id }: { id: bigint }) =>
        () => ({ ...offer(id) }),
      cover: (who: Bought) => () => cover(who),
      openedEventFilter: opened,
      boughtEventFilter: bought,
      settledEventFilter: settled,
    });
    const aid = (id: bigint) => this.aids[Number(id)] ?? refuse("aid", "AidUnknown");
    const decided = ({ id, part }: { id: bigint; part: number }) => topics("decided", id, part);
    const aidClient = () => ({
      open:
        ({ terms }: { terms: AidTerms }) =>
        () => {
          const outcomes = terms.parts.map(() => ({ tag: "Waiting", values: undefined }) as const);
          const id = BigInt(this.aids.push({ terms, outcomes }) - 1);
          emit(opened({ id }));
          return id;
        },
      pay:
        ({ id }: { id: bigint }) =>
        () => {
          const { outcomes } = aid(id);
          if (outcomes.every((o) => o.tag !== "Waiting")) refuse("pay", "NothingLeft");
          let news = 0;
          for (const [part, { tag }] of outcomes.entries()) {
            const now = this.decides[part] ?? "Waiting";
            if (tag !== "Waiting" || now === "Waiting") continue;
            outcomes[part] = { tag: now, values: undefined };
            emit(decided({ id, part }));
            news++;
          }
          if (!news) refuse("pay", "NotFinalYet");
          return [...outcomes];
        },
      aid:
        ({ id }: { id: bigint }) =>
        () =>
          structuredClone(aid(id)),
      openedEventFilter: opened,
      decidedEventFilter: decided,
    });
    const record = (label: string, hash: string) => ({
      label,
      hash,
      at: "2026-12-28T12:00:00.000Z",
    });
    return {
      marketClient,
      oracleClient,
      coverClient,
      aidClient,
      read: async (_what: string, call: Call<unknown>) => call(),
      send: async (_net: unknown, label: string, call: Call<unknown>) => {
        const { hash, result } = this.submit(label, call);
        // The later a transaction, the later its answer: a caller that doesn't wait for all of them
        // is found out.
        for (let turns = 20 * this.sent.length; turns > 0; turns--) await Promise.resolve();
        return { record: record(label, hash), result };
      },
      eventTx: async (_net: unknown, _contract: string, t: string[], label: string) => {
        const hash = this.find(t);
        return hash && record(label, hash);
      },
    };
  }
}
