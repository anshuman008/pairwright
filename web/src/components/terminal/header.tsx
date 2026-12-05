"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useState } from "react";
import { Dialog, usePhoenixAccount } from "./shared";
export function Header() {
  const path = usePathname();
  const { wallet, disconnect, connecting } = useWallet();
  const { setVisible } = useWalletModal();
  const { authority, account, error } = usePhoenixAccount();
  const [menu, setMenu] = useState(false);
  if (path === "/dev") return null;
  const status = error
    ? "Account unavailable"
    : !account
      ? "Checking account…"
      : account.state === "uninitialized"
        ? "Activation required"
        : account.canTrade
          ? "Phoenix active"
          : "Trading unavailable";
  return (
    <header>
      <div className="wrap">
        <Link className="brand" href="/">
          <svg className="logo" viewBox="0 0 32 32" aria-hidden="true">
            <path
              d="M2 22 13 7h9L11 22zm10 3 11-15h8L20 25z"
              fill="currentColor"
            />
          </svg>
          Pairwright
        </Link>
        <nav aria-label="Main">
          {[
            ["/", "Trade"],
            ["/carry", "Carry"],
            ["/replay", "Replay"],
            ["/positions", "Positions"],
          ].map(([href, title]) => (
            <Link
              key={href}
              href={href}
              className={path === href ? "active" : ""}
              aria-current={path === href ? "page" : undefined}
            >
              {title}
            </Link>
          ))}
        </nav>
        <div className="account">
          <span className="network">
            <i className="dot" />
            Solana mainnet{authority && " · " + status}
          </span>
          <button
            className="wallet"
            disabled={connecting}
            onClick={() => (authority ? setMenu(true) : setVisible(true))}
          >
            <svg
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              aria-hidden="true"
            >
              <rect x="2" y="5" width="16" height="11" rx="2" />
              <path d="m3 5 11-3v3m0 5h4" />
            </svg>
            {authority
              ? authority.slice(0, 4) + "…" + authority.slice(-4)
              : connecting
                ? "Connecting…"
                : "Connect wallet"}
          </button>
        </div>
      </div>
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
    </header>
  );
}
