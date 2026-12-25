/**
 * deployments/*.json: the only place contract ids and transaction hashes are
 * written (SPEC §7: README tables are generated from these files). Every
 * value comes from a submitted transaction; nothing is typed in by hand.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Contracts, Deployment } from "./records";
import type { TxRecord } from "./tx";

export class DeploymentFile {
  private constructor(
    readonly path: string,
    readonly data: Deployment,
  ) {}

  static exists(path: string): boolean {
    return existsSync(path);
  }

  static load(path: string): DeploymentFile {
    return new DeploymentFile(path, JSON.parse(readFileSync(path, "utf8")) as Deployment);
  }

  static create(
    path: string,
    init: Omit<Deployment, "created_at" | "updated_at" | "vintages" | "markets" | "txs">,
  ): DeploymentFile {
    const now = new Date().toISOString();
    const f = new DeploymentFile(path, {
      ...init,
      created_at: now,
      updated_at: now,
      vintages: [],
      markets: [],
      txs: [],
    });
    f.save();
    return f;
  }

  /** Appends a transaction to the log and saves at once, so a later failure loses nothing. */
  record(tx: TxRecord): TxRecord {
    this.data.txs.push(tx);
    this.save();
    return tx;
  }

  save(): void {
    this.data.updated_at = new Date().toISOString();
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, JSON.stringify(this.data, null, 2) + "\n");
  }

  /** A part of the file that an earlier step has to have written. */
  require<K extends keyof Deployment>(key: K): NonNullable<Deployment[K]> {
    const v = this.data[key];
    if (v === undefined || v === null) throw new Error(`${this.path} has no ${String(key)} yet`);
    return v;
  }

  /** One of our contracts, which has to be deployed already. */
  contract<K extends keyof Contracts>(name: K): NonNullable<Contracts[K]> {
    const c = this.data.contracts?.[name];
    if (!c) throw new Error(`${this.path} has no ${name} contract yet: deploy it first`);
    return c;
  }
}
