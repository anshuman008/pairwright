"use client";
// Phoenix account controls: create the trading account in-app, and deposit or
// withdraw USDC margin. Each action is a separate transaction.
import { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { usePhoenixFunds, type FundsStage } from "@/hooks/use-phoenix-funds";
import { useWalletUsdc } from "@/hooks/use-wallet-usdc";
import { ACCOUNT_RENT_SOL } from "@/lib/phoenix/onboard";
import { solscanTx } from "@/lib/phoenix/pair";
import { Icon } from "./icon";
import { Dialog, Row, usd, usePhoenixAccount } from "./shared";

type Mode = "create" | "deposit" | "withdraw";

const progress: Partial<Record<FundsStage, string>> = {
  building: "Preparing the transaction…",
  simulating: "Checking it with Solana…",
  signing: "Approve the transaction in your wallet.",
  confirming: "Waiting for Solana to confirm…",
};

/** Buttons for the current account state, plus the dialogs they open. */
export function PhoenixFundsActions({ className = "funds-actions" }: { className?: string }) {
  const { authority, account } = usePhoenixAccount();
  const [mode, setMode] = useState<Mode | null>(null);
  if (!authority || !account) return null;
  const uninitialized = account.state === "uninitialized";
  return (
    <>
      <div className={className}>
        {uninitialized ? (
          <button className="cta" onClick={() => setMode("create")}>
            Create Phoenix account <Icon name="next" />
          </button>
        ) : (
          <>
            <button className="fund" onClick={() => setMode("deposit")}>
              Deposit USDC
            </button>
            <button className="fund" onClick={() => setMode("withdraw")} disabled={!(account.withdrawableUsd > 0.01)}>
              Withdraw
            </button>
          </>
        )}
      </div>
      {mode && <FundsDialog mode={mode} onMode={setMode} onClose={() => setMode(null)} />}
    </>
  );
}

function FundsDialog({ mode, onMode, onClose }: { mode: Mode; onMode: (m: Mode) => void; onClose: () => void }) {
  const { authority, account, refresh } = usePhoenixAccount();
  const { wallet } = useWallet();
  const walletUsdc = useWalletUsdc(authority);
  const funds = usePhoenixFunds();
  const [amount, setAmount] = useState("");
  const [eligible, setEligible] = useState(false);
  const { stage, signature, error } = funds.state;
  const busy = !["idle", "failed", "done"].includes(stage);
  const walletName = wallet?.adapter.name ?? "wallet";

  const switchTo = (next: Mode) => {
    funds.reset();
    setAmount("");
    onMode(next);
  };
  const close = () => {
    if (busy) return;
    if (stage === "done") refresh();
    onClose();
  };

  const value = Number(amount);
  const max = mode === "deposit" ? (walletUsdc.balance ?? 0) : (account?.withdrawableUsd ?? 0);
  // Round down to the cent so "Max" never asks for more than is there.
  const maxCents = Math.floor(max * 100) / 100;
  let issue = "";
  if (mode !== "create" && amount) {
    if (!(value > 0)) issue = "Enter an amount above zero.";
    else if (value > maxCents)
      issue =
        mode === "deposit"
          ? `Your wallet has ${usd(walletUsdc.balance)} USDC.`
          : `You can withdraw up to ${usd(maxCents)} right now. The rest backs your open positions.`;
  }

  const title =
    mode === "create" ? "Create Phoenix account" : mode === "deposit" ? "Deposit USDC to Phoenix" : "Withdraw USDC from Phoenix";

  const result =
    stage === "done" ? (
      <>
        <p className="receiptcopy">
          {mode === "create"
            ? "Your Phoenix account is ready. Deposit USDC to use as margin."
            : mode === "deposit"
              ? `Deposited ${usd(value)} USDC into Phoenix.`
              : `Withdrew ${usd(value)} USDC to your wallet.`}
        </p>
        {signature && (
          <a className="all" href={solscanTx(signature)} target="_blank" rel="noreferrer">
            View on Solscan <Icon name="external" />
          </a>
        )}
        {mode === "create" ? (
          <button
            className="cta"
            onClick={() => {
              refresh();
              switchTo("deposit");
            }}
          >
            Deposit USDC <Icon name="next" />
          </button>
        ) : (
          <button className="cta" onClick={close}>
            Done <Icon name="next" />
          </button>
        )}
      </>
    ) : null;

  return (
    <Dialog title={title} onDismiss={close}>
      <div aria-live="polite">
        {result ?? (
          <>
            {mode === "create" ? (
              <>
                <p className="receiptcopy">
                  Opens a Phoenix trading account for this wallet without leaving Pairwright. You sign once, then
                  Phoenix co-signs and submits it.
                </p>
                <dl className="details">
                  <Row label="Invite or referral code">Not needed</Row>
                  <Row label="Account rent">≈ {ACCOUNT_RENT_SOL} SOL, paid from this wallet</Row>
                  <Row label="Next step">Deposit USDC as margin</Row>
                </dl>
                <label className="funds-check">
                  <input type="checkbox" checked={eligible} disabled={busy} onChange={(e) => setEligible(e.target.checked)} />
                  I’m not a US person and I’m not in a region where Phoenix is restricted.
                </label>
              </>
            ) : (
              <>
                <dl className="details">
                  <Row label="Wallet USDC">{walletUsdc.balance == null ? "—" : usd(walletUsdc.balance)}</Row>
                  <Row label="Phoenix free collateral">{usd(account?.withdrawableUsd)}</Row>
                </dl>
                <label className="k" htmlFor="funds-amount">
                  Amount
                </label>
                <div className="funds-amount">
                  <input
                    id="funds-amount"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={amount}
                    disabled={busy}
                    onChange={(e) => {
                      if (/^\d*\.?\d{0,2}$/.test(e.target.value)) setAmount(e.target.value);
                    }}
                  />
                  <small>USDC</small>
                  <button className="fund" disabled={busy || !(maxCents > 0)} onClick={() => setAmount(maxCents.toFixed(2))}>
                    Max
                  </button>
                </div>
                <p className="accountnote">
                  {mode === "deposit"
                    ? "USDC in Phoenix is margin for your positions. You can withdraw whatever isn’t backing open positions."
                    : "Only free collateral can leave Phoenix. Collateral backing open positions stays."}
                </p>
              </>
            )}
            {issue && <p className="notice">{issue}</p>}
            {stage === "failed" && error && <p className="notice">{error}</p>}
            {progress[stage] && <p className="receiptcopy">{progress[stage]}</p>}
            <button
              className="cta"
              disabled={busy || (mode === "create" ? !eligible : !amount || !!issue)}
              onClick={() => (mode === "create" ? funds.createAccount() : funds.transfer(mode, value))}
            >
              {mode === "create"
                ? `Create account in ${walletName}`
                : `${mode === "deposit" ? "Deposit" : "Withdraw"} ${value > 0 ? usd(value) : ""} in ${walletName}`}{" "}
              <Icon name="next" />
            </button>
            {mode === "create" && (
              <a className="secondary" href="https://phoenix.trade" target="_blank" rel="noreferrer">
                Create it on phoenix.trade instead <Icon name="external" />
              </a>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
