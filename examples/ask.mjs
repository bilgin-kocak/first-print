/**
 * Asks First Print for an official number, from JavaScript. It needs no key and pays no fee, and
 * nothing but Stellar's SDK:
 *
 *   npm install @stellar/stellar-sdk
 *   node ask.mjs
 */
// BEGIN readme
import { contract } from "@stellar/stellar-sdk";

const firstPrint = await contract.Client.from({
  // The witness: it answers only with numbers that GitHub has signed for.
  contractId: "CCI4QPPNMY7HBZU6BXBYPMIRVRJVDLNKCVTOFLZNGGDVC6C2R2MCCWLI",
  networkPassphrase: "Test SDF Network ; September 2015",
  rpcUrl: "https://soroban-testnet.stellar.org",
});

// How warm did Paris get on April 15, 2026? By the airport's reports, and by the official record.
for (const version of ["REPORTS", "RECORD"]) {
  const { result } = await firstPrint.resolve({
    series: "PAR_HIGH_TEMP_C",
    period: 20260415,
    policy: { tag: "Label", values: [version] },
  });
  // "Ready" comes with the value, "Pending" means not yet, "Unavailable" means never.
  if (result.tag === "Ready") console.log(version, Number(result.values[0]) / 10, "°C");
  else console.log(version, result.tag);
}
// END readme
