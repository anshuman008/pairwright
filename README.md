# Pairwright

Pairwright lets a trader build a long–short basket or buy a spot asset and short its matching perpetual on Solana. Each trade combines its legs in one wallet-signed transaction. Phoenix orders require the entire requested size to fill within the price limit. A failed leg reverts the trade.

[Watch the product walkthrough](docs/pairwright-demo.mp4)

## Try the app

1. Install Node.js 22.13 or newer. From the repo root, run the commands below.
2. Set `SOLANA_RPC_URL` in `web/.env.local` to a Solana mainnet RPC endpoint.
3. Run `npm run dev -- --port 3100` from `web`, then open [Pairwright locally](http://localhost:3100).

```sh
cd web
npm ci
cp .env.example .env.local
```

The catalog, funding history, and indicative ticket work with a disconnected wallet. Execution requires a compatible wallet, SOL for network fees, an active Phoenix trading account, and sufficient margin. Opening a carry position also requires USDC in the wallet for the spot purchase.

## Trading workflows

- **Trade** supports two to four perp legs. Choose markets and USD sizes, review lot-rounded quantities and per-leg limits, then simulate and sign. The minimum-size shortcut adds 2% headroom. Opening checks reserve 10% of free Phoenix collateral. The onchain program makes the final margin decision.
- **Carry** buys JitoSOL and shorts SOL, or buys SPYx and shorts SPY. Jupiter supplies the swap instructions. The app combines them with a Phoenix order in a v0 transaction using address lookup tables. The spot purchase and short settle together. Lot rounding and differences between spot and perp prices leave residual exposure.
- **Positions** tracks pairs created on this device. Carry positions appear on both Carry and Positions. A carry close combines a spot sale with a reduce-only buy on Phoenix. It caps each leg at the recorded and available amounts.

## Carry monitoring and replay

Open `/replay` without connecting a wallet. The 169 hourly observations span seven complete days. They pair Kraken JitoSOL/USD closes with Phoenix SOL marks and settlement amounts. The slider and margin-alert jump use modeled fills, fees and margin. The live quote button requests fresh Jupiter and Phoenix prices for the simulated quantities.

On an open carry, the position card reads the opening fills, signed funding payments, available wallet balance, executable ask depth and spot sale quote. It shows residual dollar exposure and account-wide free margin (effective collateral less initial margin). It withholds full-position P&L when the tracked sizes or fill history cannot be reconciled. Review close prepares both legs for inspection before the wallet signs.

Margin alerts require browser notification permission and HTTPS or localhost. Run the Next.js server continuously with writable persistent storage. It checks Phoenix snapshots every 15 seconds and sends a Web Push when free margin crosses below the chosen dollar threshold. Delivery re-arms after recovery. The server keeps subscriptions and generated VAPID keys in `web/.pairwright` or `PAIRWRIGHT_DATA_DIR`. Set `VAPID_SUBJECT` to your contact URI in production. An optional Yellowstone endpoint and token enable confirmed trader-account updates between snapshots. The app never needs a private trading key for alerts.

## Reading carry estimates

The displayed annual rate combines current short funding with the daily-equivalent staking rate for JitoSOL. It uses spot purchase notional as its basis. Fees, slippage, extra margin capital and future rate changes affect realized returns. The history chart uses settled Phoenix rates for the last 30 complete UTC days. A blank day means no settlements were returned for that date.

## Verification

From `web`, run `npm run lint` and `npm run build`. With the local app running, this command builds and simulates a carry open for each asset and builds the corresponding closes. It only needs a public address. Replace the placeholder with an active Phoenix account.

```sh
APP_ORIGIN=http://localhost:3100 npx tsx scripts/carry-sim.mts YOUR_PUBLIC_ADDRESS 5
```

For a simulation using SOL to fund the spot leg, append `--pay-sol`. The app uses wallet USDC. Simulation scripts do not sign or broadcast transactions.
