import { Suspense } from "react";
import { WalletHedge } from "@/components/terminal/wallet-hedge";
import "./hedge.css";

export const metadata = { title: "Wallet Hedge · Pairwright" };

export default function HedgePage() {
  return (
    <Suspense fallback={<p className="accountnote">Loading Wallet Hedge…</p>}>
      <WalletHedge />
    </Suspense>
  );
}
