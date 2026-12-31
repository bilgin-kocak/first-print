/** What a transaction on the ledger asked a contract for. */
import type { Net } from "@first-print/chain/network";
import { Address, TransactionBuilder, scValToNative } from "@stellar/stellar-sdk";
import { getJson } from "./horizon";

export interface ContractCall {
  contract: string;
  name: string;
  args: unknown[];
}

/** Reads it from the transaction's envelope. */
export function callIn(envelope: string, passphrase: string): ContractCall {
  const op = TransactionBuilder.fromXDR(envelope, passphrase).operations[0];
  if (op?.type !== "invokeHostFunction" || op.func.type !== "hostFunctionTypeInvokeContract")
    throw new Error("not a contract call");
  const { contractAddress, functionName, args } = op.func.invokeContract;
  return {
    contract: Address.fromScAddress(contractAddress).toString(),
    name: functionName.toString(),
    args: args.map(scValToNative),
  };
}

/** Horizon keeps testnet's transactions until the next reset, an RPC node only for a week. */
export async function readCall(net: Net, tx: string): Promise<ContractCall> {
  const { envelope_xdr } = await getJson<{ envelope_xdr: string }>(
    `${net.horizonUrl}/transactions/${tx}`,
  );
  return callIn(envelope_xdr, net.passphrase);
}
