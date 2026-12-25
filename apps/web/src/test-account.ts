/**
 * The visitor's test account while the page is open. next.ts says how the browser keeps one and how
 * a link opens one.
 */
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Keypair } from "@stellar/stellar-sdk";
import { linksAccount, openAccount } from "./next";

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
