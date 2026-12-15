"use client";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { Icon } from "./icon";
import { useState, type ReactNode } from "react";
import { Dialog, usePhoenixAccount } from "./shared";
export function TerminalShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { wallet, disconnect, connecting } = useWallet();
  const { setVisible } = useWalletModal();
  const { authority, account, error } = usePhoenixAccount();
  const [menu, setMenu] = useState(false);
  if (path === "/dev") return children;
  const status = error
    ? "Account unavailable"
    : !account
      ? "Checking account…"
      : account.state === "uninitialized"
        ? "No Phoenix account yet"
        : account.canTrade
          ? "Phoenix active"
          : "Trading unavailable";
  return (
    <div className="pw-shell">
      <aside className="site-rail">
        <Link className="brand" href="/">
          <Image className="logo" src="/icon.svg" alt="" width={30} height={30} unoptimized />
          Pairwright
        </Link>
        <nav aria-label="Main">
          {(
            [
              ["/", "Trade", "trade"],
              ["/carry", "Carry", "layers"],
              ["/hedge", "Hedge", "wallet"],
              ["/replay", "Replay", "history"],
              ["/positions", "Positions", "portfolio"],
              ...(process.env.NEXT_PUBLIC_STATS_PUBLIC === "true" ? ([["/stats", "Stats", "activity"]] as const) : []),
            ] as const
          ).map(([href, title, icon]) => (
            <Link
              key={href}
              href={href}
              aria-current={href === path ? "page" : undefined}
            >
              <Icon name={icon} />
              {title}
            </Link>
          ))}
        </nav>
        <div className="rail-account">
          <span className="rail-network">
            <svg viewBox="0 0 24 24" className="rail-pulse-svg" aria-hidden="true">
              <circle cx="12" cy="12" r="3.2" fill="none" stroke="#4ADE80" strokeWidth="1" opacity="0">
                <animate attributeName="r" values="3.2;10.5" dur="2.4s" repeatCount="indefinite" />
                <animate attributeName="opacity" values="0.72;0" dur="2.4s" repeatCount="indefinite" />
              </circle>
              <circle cx="12" cy="12" r="3.2" fill="none" stroke="#4ADE80" strokeWidth="0.8" opacity="0">
                <animate attributeName="r" values="3.2;10.5" dur="2.4s" begin="1.15s" repeatCount="indefinite" />
                <animate attributeName="opacity" values="0.5;0" dur="2.4s" begin="1.15s" repeatCount="indefinite" />
              </circle>
              <circle cx="12" cy="12" r="5.4" fill="none" stroke="#4ADE80" strokeOpacity="0.28" strokeWidth="0.75" />
              <circle cx="12" cy="12" r="2.3" fill="#6EE7B7" />
            </svg>
            Solana mainnet
          </span>
          {authority && <span className="rail-status">{status}</span>}
          <button
            className="wallet"
            disabled={connecting}
            onClick={() => (authority ? setMenu(true) : setVisible(true))}
          >
            <Icon name="wallet" />
            {authority
              ? authority.slice(0, 4) + "…" + authority.slice(-4)
              : connecting
                ? "Connecting…"
                : "Connect wallet"}
          </button>
        </div>
      </aside>
      <div className="site-content">{children}</div>
      {menu && (
        <Dialog
          title={wallet?.adapter.name ?? "Wallet"}
          onDismiss={() => setMenu(false)}
        >
          <p className="address mono">{authority}</p>
          <p className="muted">{status} · Solana mainnet</p>
          <button
            className="cta"
            onClick={() => {
              setMenu(false);
              void disconnect();
            }}
          >
            Disconnect wallet
          </button>
        </Dialog>
      )}
    </div>
  );
}
