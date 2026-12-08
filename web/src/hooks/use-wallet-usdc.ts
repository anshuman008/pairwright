"use client";
// Wallet USDC balance (all token accounts for the USDC mint), polled every 5 seconds.
import { useEffect, useState } from "react";
import { useConnection } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { USDC_MINT } from "@/lib/jupiter";

export function useWalletUsdc(authority: string | null) {
  const { connection } = useConnection();
  const [balance, setBalance] = useState<number | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!authority) return;
    const owner = new PublicKey(authority);
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const { value } = await connection.getParsedTokenAccountsByOwner(
          owner,
          { mint: new PublicKey(USDC_MINT) },
        );
        const raw = value.reduce(
          (sum, row) =>
            sum + BigInt(row.account.data.parsed.info.tokenAmount.amount),
          BigInt(0),
        );
        if (active) {
          setBalance(Number(raw) / 1e6);
          setError(false);
        }
      } catch {
        if (active) {
          setBalance(null);
          setError(true);
        }
      }
      if (active) timer = setTimeout(read, 5000);
    }
    void read();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [authority, connection]);
  return { balance, error };
}
