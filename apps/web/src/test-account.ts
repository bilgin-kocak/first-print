/** The visitor's test account: how the browser keeps one, how a link opens one, and the hook. */
import { useEffect, useRef, useState, type RefObject } from "react";
import { Keypair, StrKey } from "@stellar/stellar-sdk";

const KEY = "first-print/testnet-account";
const LINK = "#account=";
/** Tells the other parts of the page that one of them has made an account. */
const MADE = "first-print:account";
const accountOf = (secret: string) =>
  StrKey.isValidEd25519SecretSeed(secret) ? Keypair.fromSecret(secret) : undefined;

/** The parts of the page that use the account. */
export type AccountPart = "next" | "cover-next" | "weather";

/** Whether an address links to an account. */
export const linksAccount = (hash: string) => hash.startsWith(LINK);

/** Where on the page such a link leads. */
export const accountPart = (hash: string): AccountPart =>
  (["cover-next", "weather"] as const).find((part) => hash.endsWith(`/${part}`)) ?? "next";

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

/** One that the browser refused to store. Every part of the page has to use the same one. */
let unstored: Keypair | undefined;

/**
 * The visitor's account. One that the page's address links to is used instead, and is kept only if
 * there was none.
 */
export function openAccount(): Keypair | undefined {
  const { hash } = window.location;
  const linked = linksAccount(hash) ? accountOf(hash.slice(LINK.length).split("/")[0]!) : undefined;
  const own = keptAccount();
  if (linked && !own) keepAccount(linked);
  return linked ?? own ?? unstored;
}

/** Stores the account, if the browser lets it. */
export function keepAccount(kp: Keypair): void {
  const stored = storage((s) => {
    s.setItem(KEY, kp.secret());
    return true;
  });
  unstored = stored ? undefined : kp;
}

/**
 * A link that opens this account on another device, at the part of the page where it was used. What
 * comes after # is never sent to a server.
 */
export const accountLink = (kp: Keypair, part: AccountPart = "next") =>
  `${window.location.origin}${window.location.pathname}${LINK}${kp.secret()}${part === "next" ? "" : `/${part}`}`;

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
  // Another tab or another part of the page can make one while this one is open.
  useEffect(() => {
    const onStorage = () => setAccount((old) => old ?? openAccount());
    const onMade = (e: Event) => setAccount((old) => old ?? (e as CustomEvent<Keypair>).detail);
    window.addEventListener("storage", onStorage);
    window.addEventListener(MADE, onMade);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(MADE, onMade);
    };
  }, []);

  const show = (kp: Keypair) => void window.dispatchEvent(new CustomEvent(MADE, { detail: kp }));
  return { account, user, shown, show };
}
