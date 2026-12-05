"use client";
// Manual check: which installed wallets can sign Solana v1 transactions
// (SIMD-0385, up to 4096 bytes)? Builds a memo-only transaction and asks the
// wallet to SIGN it. Nothing is ever sent to the network, so no fees.
import {
  address,
  appendTransactionMessageInstruction,
  compileTransaction,
  createTransactionMessage,
  getBase58Decoder,
  getTransactionDecoder,
  getTransactionEncoder,
  pipe,
  setTransactionMessageConfig,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type Blockhash,
} from "@solana/kit";
import type { SolanaSignTransactionFeature, SolanaTransactionVersion } from "@solana/wallet-standard-features";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import type { StandardConnectFeature } from "@wallet-standard/features";
import { getWallets } from "@wallet-standard/app";
import { useEffect, useState, useSyncExternalStore } from "react";
import { rpcEndpoint } from "@/lib/phoenix/client";

const MEMO_PROGRAM = address("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const CHAIN = "solana:mainnet";

type Variant = { id: string; label: string; version: 0 | 1; memoBytes: number };
const VARIANTS: Variant[] = [
  { id: "v0", label: "Sign v0 (control)", version: 0, memoBytes: 40 },
  { id: "v1", label: "Sign v1 (small)", version: 1, memoBytes: 40 },
  { id: "v1-big", label: "Sign v1 (~2.5 KB, over the old 1232-byte limit)", version: 1, memoBytes: 2_300 },
];

const walletsApi = typeof window === "undefined" ? null : getWallets();
const subscribe = (cb: () => void) => {
  if (!walletsApi) return () => {};
  const offs = [walletsApi.on("register", cb), walletsApi.on("unregister", cb)];
  return () => offs.forEach((off) => off());
};
let cached: readonly Wallet[] = [];
const snapshot = () => {
  const next = walletsApi?.get() ?? [];
  if (next.length !== cached.length || next.some((w, i) => w !== cached[i])) cached = next;
  return cached;
};

function versions(wallet: Wallet, feature: `${string}:${string}`): SolanaTransactionVersion[] | null {
  const f = wallet.features[feature] as { supportedTransactionVersions?: readonly SolanaTransactionVersion[] } | undefined;
  return f?.supportedTransactionVersions ? [...f.supportedTransactionVersions] : null;
}

async function latestBlockhash() {
  const res = await fetch(rpcEndpoint(), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getLatestBlockhash", params: [{ commitment: "confirmed" }] }),
  }).then((r) => r.json());
  const v = res.result.value;
  return { blockhash: v.blockhash as Blockhash, lastValidBlockHeight: BigInt(v.lastValidBlockHeight) };
}

async function buildTestTransaction(payer: string, variant: Variant): Promise<Uint8Array> {
  const text = `Pairwright ${variant.id} sign test. Not broadcast. `;
  const memo = new TextEncoder().encode(text.padEnd(variant.memoBytes, "."));
  const lifetime = await latestBlockhash();
  const ix = { programAddress: MEMO_PROGRAM, data: memo };
  const payerAddress = address(payer);
  if (variant.version === 0) {
    const message = pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayer(payerAddress, m),
      (m) => setTransactionMessageLifetimeUsingBlockhash(lifetime, m),
      (m) => appendTransactionMessageInstruction(ix, m),
    );
    return new Uint8Array(getTransactionEncoder().encode(compileTransaction(message)));
  }
  const message = pipe(
    createTransactionMessage({ version: 1 }),
    // v1 budgets zero compute/data unless set explicitly.
    (m) => setTransactionMessageConfig({ computeUnitLimit: 50_000, loadedAccountsDataSizeLimit: 256_000 }, m),
    (m) => setTransactionMessageFeePayer(payerAddress, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(lifetime, m),
    (m) => appendTransactionMessageInstruction(ix, m),
  );
  return new Uint8Array(getTransactionEncoder().encode(compileTransaction(message)));
}

type Result = { ok: boolean; text: string };

function WalletRow({ wallet }: { wallet: Wallet }) {
  const [account, setAccount] = useState<WalletAccount | null>(null);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const sign = versions(wallet, "solana:signTransaction");
  const signAndSend = versions(wallet, "solana:signAndSendTransaction");

  const connect = async () => {
    const f = wallet.features["standard:connect"] as StandardConnectFeature["standard:connect"] | undefined;
    if (!f) return setResults({ connect: { ok: false, text: "Wallet has no standard:connect feature" } });
    const { accounts } = await f.connect();
    setAccount(accounts[0] ?? null);
  };

  const run = async (variant: Variant) => {
    if (!account) return;
    setBusy(variant.id);
    try {
      const bytes = await buildTestTransaction(account.address, variant);
      const feature = wallet.features["solana:signTransaction"] as
        | SolanaSignTransactionFeature["solana:signTransaction"]
        | undefined;
      if (!feature) throw new Error("Wallet has no solana:signTransaction feature");
      const [out] = await feature.signTransaction({ account, transaction: bytes, chain: CHAIN });
      const signed = getTransactionDecoder().decode(out.signedTransaction);
      const sig = signed.signatures[account.address as keyof typeof signed.signatures];
      const signedOk = Boolean(sig && sig.some((b) => b !== 0));
      const sameMessage =
        signed.messageBytes.length === getTransactionDecoder().decode(bytes).messageBytes.length;
      setResults((r) => ({
        ...r,
        [variant.id]: {
          ok: signedOk,
          text: signedOk
            ? `Signed. ${bytes.length} bytes sent to wallet, ${out.signedTransaction.length} returned. Sig ${getBase58Decoder().decode(sig!).slice(0, 16)}…${sameMessage ? "" : " (wallet changed the message)"}`
            : "Wallet returned the transaction without a signature",
        },
      }));
    } catch (e) {
      setResults((r) => ({ ...r, [variant.id]: { ok: false, text: String((e as Error)?.message ?? e) } }));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="space-y-3 rounded border border-neutral-700 p-4">
      <div className="flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={wallet.icon} alt="" width={24} height={24} />
        <strong>{wallet.name}</strong>
        <span className="text-neutral-400">v{wallet.version}</span>
      </div>
      <div>
        signTransaction versions: <code>{sign ? JSON.stringify(sign) : "not supported"}</code>
        <br />
        signAndSendTransaction versions: <code>{signAndSend ? JSON.stringify(signAndSend) : "not supported"}</code>
        <br />
        Advertises v1: <strong>{sign?.includes(1) ? "yes" : "no"}</strong>
      </div>
      {!account ? (
        <button className="rounded bg-sky-700 px-3 py-1" onClick={connect}>
          Connect {wallet.name}
        </button>
      ) : (
        <div className="space-y-2">
          <div className="text-neutral-400">Account {account.address}</div>
          {VARIANTS.map((v) => (
            <div key={v.id} className="flex flex-wrap items-center gap-3">
              <button
                disabled={busy !== null}
                className="rounded bg-emerald-700 px-3 py-1 disabled:opacity-40"
                onClick={() => run(v)}
              >
                {busy === v.id ? "Waiting for wallet…" : v.label}
              </button>
              {results[v.id] && (
                <span className={results[v.id].ok ? "text-emerald-400" : "text-rose-400"}>
                  {results[v.id].ok ? "✓ " : "✗ "}
                  {results[v.id].text}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
      {results.connect && <div className="text-rose-400">{results.connect.text}</div>}
    </section>
  );
}

export function V1SignTest() {
  const wallets = useSyncExternalStore(subscribe, snapshot, () => cached);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []); // eslint-disable-line react-hooks/set-state-in-effect
  const solana = wallets.filter((w) => w.chains.some((c) => c.startsWith("solana:")));
  if (!mounted) return null;
  return (
    <main className="mx-auto w-full max-w-3xl space-y-4 p-6 font-mono text-sm">
      <h1 className="text-lg font-bold">v1 transaction signing test</h1>
      <p className="text-neutral-400">
        Each button builds a memo-only transaction and asks the wallet to sign it. Nothing is broadcast, so no
        fees are charged and no funds move.
      </p>
      {solana.length === 0 && <p>No Solana wallets detected. Install or unlock Phantom, Solflare or Backpack.</p>}
      {solana.map((w) => (
        <WalletRow key={w.name} wallet={w} />
      ))}
    </main>
  );
}
