import type { Keypair } from "@stellar/stellar-sdk";
import { accountLink, keptAccount, type AccountPart } from "../test-account";
import { Copy, Ext, Hash } from "./ui";

/** Which account the page uses, and the link that opens it elsewhere. */
export function AccountNote({
  account,
  part,
  href,
}: {
  account: Keypair;
  /** Where on the page it was used. */
  part: AccountPart;
  href: (user: string) => string | undefined;
}) {
  const user = account.publicKey();
  const link = accountLink(account, part);
  // Asked each time, because the browser can delete it.
  const kept = keptAccount()?.publicKey();
  return (
    <p className="next-account">
      {kept === user
        ? "This browser keeps your test account"
        : kept
          ? "This browser keeps another test account. This one came with your link:"
          : "This browser won’t store your test account"}{" "}
      <Ext href={href(user)}>
        <Hash value={user} chars={6} />
      </Ext>
      . {kept === user && "Safari deletes it a week after your last click here. "}Save{" "}
      <a href={link}>the link to it</a> (
      <Copy text={link} label="copy" />){" "}
      {kept ? "to be sure that you can collect" : "before you close this tab, or you can’t collect"}
      . It works on any device, and whoever has it can use the account.
    </p>
  );
}
