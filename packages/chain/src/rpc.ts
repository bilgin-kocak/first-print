/**
 * The RPC node that every read, simulation and submission goes through. The
 * public ones are shared: an overloaded node turns a request away and asks the
 * caller to come back. And there are several behind one address, of which one
 * can be a ledger late. So a request waits and tries again before it fails.
 */
import { rpc } from "@stellar/stellar-sdk";
import type { Net } from "./network";

export interface Patience {
  /** Tries in all. */
  attempts?: number;
  /** The wait before the second try. It doubles with every try after that. */
  delayMs?: number;
  /** How long one request may wait for its answer. */
  answerMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

/** What nodes say when they turn a request away unread. */
const BUSY = /queue (is )?full|retry later|processing limit|too many requests/i;

/** An answer that came with HTTP 200 but only says that the node is overloaded. */
function saysBusy(data: unknown): boolean {
  const { error, result } = (data ?? {}) as {
    error?: { message?: unknown };
    result?: { error?: unknown } | null;
  };
  // Some nodes report it as the outcome of a simulation. A contract's own error starts with
  // "HostError".
  const said = error?.message ?? result?.error;
  return typeof said === "string" && !said.startsWith("HostError") && BUSY.test(said);
}

/** What an answer says about ledgers: the node's newest one, and that of the transaction asked for. */
function ledgers(data: unknown): { latestLedger?: number; ledger?: number; status?: string } {
  return ((data ?? {}) as { result?: ReturnType<typeof ledgers> | null }).result ?? {};
}

/**
 * By address, the newest ledger in which a node there has shown us a transaction. Every contract
 * client has a server of its own, so this is kept for all of them.
 */
const seen = new Map<string, number>();
const newestAt = (url: string) => seen.get(url) ?? 0;

/**
 * An answer from before a ledger that we know of. A node that is late still gives the sequence
 * number that our last transaction used up, and doesn't know the contract that it made. If it took
 * a transaction, though, that is as good as from any other.
 */
function isLate(url: string, data: unknown): boolean {
  const { latestLedger = Infinity, status = "" } = ledgers(data);
  return latestLedger < newestAt(url) && !["PENDING", "DUPLICATE"].includes(status);
}

/** No answer at all, or an HTTP status that may pass. */
function mayPass(e: unknown): boolean {
  const status = (e as { response?: { status?: number } } | null)?.response?.status;
  return status === undefined || status === 429 || status >= 500;
}

type Sendable = Parameters<rpc.Server["sendTransaction"]>[0];

/** Three ledgers, about. A transaction that isn't in one of them may be lost. */
const RESEND_MS = 15_000;

class PatientServer extends rpc.Server {
  private readonly pause: (tries: number) => Promise<void>;
  private readonly attempts: number;
  /** The transactions that a node took from us, by hash, and when it last did. */
  private readonly taken = new Map<string, { tx: Sendable; at: number }>();

  constructor(url: string, opts: rpc.Server.Options, o: Patience) {
    super(url, { ...opts, timeout: o.answerMs ?? 30_000 });
    const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    this.attempts = o.attempts ?? 6;
    this.pause = (tries) => sleep((o.delayMs ?? 1_000) * 2 ** (tries - 1));
    const post = this.httpClient.post;
    this.httpClient.post = async (...request) => {
      for (let i = 1; ; i++) {
        try {
          const res = await post.apply(this.httpClient, request);
          seen.set(url, Math.max(newestAt(url), ledgers(res.data).ledger ?? 0));
          const useless = saysBusy(res.data) || isLate(url, res.data);
          if (!useless || i >= this.attempts) return res as never;
        } catch (e) {
          if (i >= this.attempts || !mayPass(e)) throw e;
        }
        await this.pause(i);
      }
    };
  }

  /**
   * The same signed transaction can't run twice, so sending it again is safe.
   * An earlier try may have got through although its answer was lost. Then a
   * node calls this one a duplicate, or tells us to come back later, or finds
   * its sequence number used. So before that counts as a refusal, the
   * transaction is looked up.
   */
  override async sendTransaction(tx: Sendable): Promise<rpc.Api.SendTransactionResponse> {
    for (let i = 1; ; i++) {
      const r = await super.sendTransaction(tx);
      if (
        r.status === "PENDING" ||
        r.status === "DUPLICATE" ||
        (await this._getTransaction(r.hash)).status !== rpc.Api.GetTransactionStatus.NOT_FOUND
      ) {
        this.taken.set(r.hash, { tx, at: Date.now() });
        return { ...r, status: "PENDING" };
      }
      if (r.status === "ERROR" || i >= this.attempts) return r;
      await this.pause(i);
    }
  }

  /**
   * A node can take a transaction and lose it before a ledger has it. So while somebody waits for
   * one of ours that isn't there, it is sent again now and then. What the node says to that doesn't
   * matter: the next look at the ledger shows what became of it.
   */
  override async getTransaction(hash: string): Promise<rpc.Api.GetTransactionResponse> {
    const found = await super.getTransaction(hash);
    const ours = this.taken.get(hash);
    if (
      ours &&
      found.status === rpc.Api.GetTransactionStatus.NOT_FOUND &&
      Date.now() - ours.at >= RESEND_MS
    ) {
      ours.at = Date.now();
      await super.sendTransaction(ours.tx).catch(() => undefined);
    }
    return found;
  }
}

type Node = Pick<Net, "rpcUrl" | "allowHttp">;

export function rpcServer(net: Node, o: Patience = {}): rpc.Server {
  return new PatientServer(net.rpcUrl, { allowHttp: net.allowHttp }, o);
}

/**
 * Waits until a node has the ledger with this transaction, which somebody else sent for us. After
 * that, no answer from a node without it is believed. After ten tries it goes on without: the
 * transaction went through, and a call that comes too early for its node fails and says so.
 */
export async function landed(net: Node, hash: string, sleep: (ms: number) => Promise<void>) {
  const server = rpcServer(net, { sleep });
  for (let i = 1; i <= 10; i++) {
    const { status } = await server._getTransaction(hash);
    if (status !== rpc.Api.GetTransactionStatus.NOT_FOUND) return;
    await sleep(1_000);
  }
}

/**
 * Close time of the latest ledger, in unix seconds: the time that contracts go by. It comes with
 * every answer about a transaction, also about one that doesn't exist. `getLatestLedger` would send
 * the whole ledger along with it, 400 KB on testnet.
 */
export async function ledgerTime(net: Node): Promise<number> {
  const { latestLedgerCloseTime } = await rpcServer(net).getTransaction("0".repeat(64));
  return Number(latestLedgerCloseTime);
}
