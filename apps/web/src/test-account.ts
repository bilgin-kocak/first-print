/** The visitor's test account: how the browser keeps one, how a link opens one, and the hook. */
import { useEffect, useRef, useState, type RefObject } from "react";
import { Keypair, StrKey } from "@stellar/stellar-sdk";

const KEY = "first-print/testnet-account";
const LINK = "#account=";
const accountOf = (secret: string) =>
  StrKey.isValidEd25519SecretSeed(secret) ? Keypair.fromSecret(secret) : undefined;

/** Whether an address links to an account. */
export const linksAccount = (hash: string) => hash.startsWith(LINK);

/** A browser can refuse to store anything. Then the account lasts as long as the tab. */
function storage<T>(run: (s: Storage) => T): T | undefined {
  try {
    return run(window.localStorage);
  } catch {
    return undefined;
  }
}

/** The account this browser keeps. */
export const keptAccount = (): Keypair | undefined =>
  accountOf(storage((s) => s.getItem(KEY)) ?? "");

/**
 * The visitor's account. One that the page's address links to is used instead, and is kept only if
 * there was none.
 */
export function openAccount(): Keypair | undefined {
  const { hash } = window.location;
  const linked = linksAccount(hash) ? accountOf(hash.slice(LINK.length)) : undefined;
  const own = keptAccount();
  if (linked && !own) keepAccount(linked);
  return linked ?? own;
}

/** Stores the account, if the browser lets it. */
export function keepAccount(kp: Keypair): void {
  storage((s) => s.setItem(KEY, kp.secret()));
}

/** A link that opens this account on another device. The part after # is never sent to a server. */
export const accountLink = (kp: Keypair) =>
  `${window.location.origin}${window.location.pathname}${LINK}${kp.secret()}`;

export interface TestAccount {
  account?: Keypair;
  /** Its public key. */
  user?: string;
  /**
   * The public key on the page now, for a call under way: the account can change before that ends.
   */
  shown: RefObject<string | undefined>;
  /** Puts an account on the page, unless there is one already. */
  show: (kp: Keypair) => void;
}

/**
 * Calls `opened` when a link to an account is opened in this tab, until the returned function is
 * called.
 */
export function onAccountLink(opened: () => void): () => void {
  const onHash = () => {
    if (linksAccount(window.location.hash)) opened();
  };
  window.addEventListener("hashchange", onHash);
  return () => window.removeEventListener("hashchange", onHash);
}

export function useTestAccount(): TestAccount {
  const [account, setAccount] = useState(openAccount);
  const user = account?.publicKey();
  const shown = useRef<string>(undefined);
  useEffect(() => {
    shown.current = user;
  }, [user]);

  useEffect(() => onAccountLink(() => setAccount((old) => openAccount() ?? old)), []);
  // Another tab can make one while this one is open.
  useEffect(() => {
    const onStorage = () => setAccount((old) => old ?? openAccount());
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  return { account, user, shown, show: (kp) => setAccount((old) => old ?? kp) };
}
