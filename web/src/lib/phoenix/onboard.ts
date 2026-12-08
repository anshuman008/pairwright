// Create a Phoenix trading account from Pairwright (Phoenix builder onboarding).
// The browser calls Phoenix directly, not through our API proxy, so Phoenix
// sees the trader's own connection for its access and region checks.
//   1. POST build-register-ixs → the register instructions for this wallet
//   2. the wallet signs as trader and fee payer
//   3. POST send-register-ixs → Phoenix validates, co-signs as onboarder and sends
import { Buffer } from "buffer";
import {
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
  type Connection,
} from "@solana/web3.js";

const EXCHANGE_API = "https://perp-api.phoenix.trade/v1/exchange";

const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));

/** Approximate rent for a new Phoenix trader account (128 positions), measured by simulation. */
export const ACCOUNT_RENT_SOL = 0.0142;

type ApiInstruction = {
  programId: string;
  data: number[];
  keys: { pubkey: string; isSigner: boolean; isWritable: boolean }[];
};

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${EXCHANGE_API}/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const reason = json?.message ?? json?.error ?? `HTTP ${res.status}`;
    throw new Error(`Phoenix couldn't create the account: ${reason}.`);
  }
  return json as T;
}

/** Unsigned register transaction with the trader as fee payer. */
export async function buildRegisterTx(connection: Connection, authority: string) {
  const res = await post<{ instructions: ApiInstruction[] }>("build-register-ixs", {
    traderAuthority: authority,
    txFeePayer: authority,
  });
  const instructions = res.instructions.map(
    (ix) =>
      new TransactionInstruction({
        programId: new PublicKey(ix.programId),
        data: Buffer.from(ix.data),
        keys: ix.keys.map((k) => ({ pubkey: new PublicKey(k.pubkey), isSigner: k.isSigner, isWritable: k.isWritable })),
      }),
  );
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const message = new TransactionMessage({
    payerKey: new PublicKey(authority),
    recentBlockhash: blockhash,
    instructions,
  }).compileToV0Message();
  return { tx: new VersionedTransaction(message), lastValidBlockHeight };
}

/** Send the trader-signed transaction; Phoenix adds the onboarder signature and submits it. */
export async function sendRegisterTx(tx: VersionedTransaction, authority: string) {
  const res = await post<{ signature: string }>("send-register-ixs", {
    transaction: toBase64(tx.serialize()),
    traderAuthority: authority,
    txFeePayer: authority,
  });
  return res.signature;
}
