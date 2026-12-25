/** The keys that `fp settle` and `fp claim` sign with. */
import type { Deployment, Keys } from "@first-print/chain";
import type { Keypair } from "@stellar/stellar-sdk";

/**
 * The key of one of the deployment's own accounts. Any other key would fail
 * later, with an error that doesn't say why, so this stops at once.
 */
export function signer(d: Pick<Deployment, "accounts">, role: string, keys: Keys): Keypair {
  const account = d.accounts[role];
  if (!account)
    throw new Error(
      `this deployment has no ${role} account, only ${Object.keys(d.accounts).join(", ")}`,
    );
  const kp = keys.existing(role);
  if (kp?.publicKey() === account) return kp;
  const held = kp ? "another one" : "none";
  throw new Error(
    `this deployment's ${role} is ${account}, and there is ${held} in ${keys.where}. Only the run that made the deployment has its keys`,
  );
}
