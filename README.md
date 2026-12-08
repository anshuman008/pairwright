# Pairwright

Pairwright is a trading terminal for hedged positions on Solana. It opens every leg of a trade in **one wallet-signed transaction**: either all legs fill in full, or none do and nothing is executed.

- **Pairs and baskets:** long one market and short another (two to four Phoenix perp legs), sized in USD.
- **Cash-and-carry:** buy a Solana spot token and short the matching Phoenix perp in the same transaction, then collect the perp's funding while price moves roughly cancel out.

Other venues fill multi-leg trades one leg at a time, so a trader can end up with one leg open and the other missing. On Solana, a Jupiter swap and several Phoenix orders can share a single atomic transaction. Pairwright is built around that.

**Live app:** [app.pairwright.xyz](https://app.pairwright.xyz) · [pairwright.xyz](https://www.pairwright.xyz)

![Pair terminal: NVDA / AMD with the ratio chart, ±2σ bands and order ticket](docs/screens/terminal.webp)

## What it does

| Area | What the trader gets |
|---|---|
| **Trade** | Two to four perp legs in one transaction. A ratio chart of the legs with its z-score and ±2σ bands, correlation, a funding estimate, lot-rounded sizes and per-leg price limits. The minimum-size shortcut adds 2% headroom, and opening keeps a 10% buffer of free Phoenix collateral. **Deposit in the same transaction:** if free collateral is short, the ticket moves the shortfall plus 10% from the wallet's USDC into Phoenix as the first instruction, so the deposit and every leg still take one signature, and a leg that can't fill reverts the deposit too. **Beta-neutral sizing** sets the short side to β × the long dollars, with β regressed from 30 days of 4-hour Phoenix mark returns; it is offered only when the sides are at least 0.3 correlated. After a pair opens, **Post on X** and **Copy link** share a link such as `/?legs=NVDA:long:500,AMD:short:500&tx=…` that opens the same ticket. On X, Telegram and Discord it unfurls into a card with the legs, the 30-day ratio chart, beta, correlation and z-score (`/api/og/pair`). The card says the pair was opened only when the server confirms the transaction on Solana and finds the Phoenix program in it. |
| **Carry scanner** | 75 Phoenix markets matched to a Solana spot token: xStocks such as NVDAx and TSLAx, plus crypto. Each pair is price-checked against the Phoenix mark. Rows are ranked by net yield **at the trader's size**, using live Jupiter buy and sell quotes and Phoenix taker fees. Columns show round-trip cost, days to break even and net APR over 7, 30 or 90 days. **Trade** opens the row in the carry ticket. |
| **Spot with any hedge** | Hold a liquid spot token and short a different perp in one transaction, such as COINx against BTC or AAPLx against SPY. This keeps a relative-value bet, but the long side is spot, so it pays no perp funding. Phoenix equity perp longs paid about 2–12% APR over the last week (MSTR 2.5%, COIN 4.5%, NVDA 11.5%), which this avoids. The pair ticket shows how much funding the long legs pay and links a two-leg pair straight into this ticket. |
| **Carry presets** | JitoSOL with a SOL short (staking yield plus funding) and SPYx with a SPY short. The ticket can also hedge JitoSOL the wallet already holds. |
| **Hedge Health** | For each open carry: how far the short has drifted from the wallet's spot, the estimated liquidation price and its distance from the mark, the collateral needed for a 30% buffer, and a warning when funding flips against the short. One transaction re-sizes the hedge. A buy-back is reduce-only, so it can never flip the position. **Rebalance margin** turns wallet-side spot gains into Phoenix margin. In one transaction it sells a solved fraction of the spot, buys back the same fraction of the short (reduce-only) and deposits the USDC, restoring a 35% liquidation buffer while the hedge stays neutral. |
| **Phoenix account** | No Phoenix account yet? **Create Phoenix account** opens one from Pairwright through Phoenix's builder onboarding: the wallet signs once (about 0.014 SOL of rent), and Phoenix co-signs and submits. The browser calls Phoenix directly, so Phoenix's own access and region checks apply. **Deposit USDC** and **Withdraw** move margin between the wallet and Phoenix, each as its own transaction. These sit in the pair ticket, the carry tickets and Positions. |
| **Positions** | Pairs and carries opened on this device. Closing a carry sells the spot and buys back the short in one transaction, capping each leg at the recorded and available amounts. |
| **Replay and alerts** | A seven-day carry replay that needs no wallet. Optional Web Push alerts fire when free margin drops below a threshold. |

### Why Hedge Health matters

The spot side of a carry sits in the wallet, and Phoenix only sees the short. When the price rises, the spot gains in the wallet while the short loses margin on Phoenix. A position can be fully hedged in dollar terms and still be liquidated. Pairwright shows the liquidation distance before opening: it warns below 30% and blocks below 15%. It then keeps monitoring the open position.

## Screenshots

| | |
|---|---|
| ![Carry scanner ranking markets by net APR at the trader's size](docs/screens/carry-scanner.webp) | ![Pair and basket ideas](docs/screens/trade-ideas.webp) |
| **Carry scanner:** markets ranked by net APR at your size, after round-trip costs. | **Ideas:** ready-made pairs and baskets, loaded into the ticket in one click. |
| ![Hedge Health on a live JitoSOL hedge](docs/screens/hedge-health.webp) | ![Positions with an open TLT / SPY pair](docs/screens/positions.webp) |
| **Hedge Health:** drift, liquidation distance and margin on a live JitoSOL hedge. | **Positions:** an open TLT / SPY pair with per-leg entry and mark PnL. |

## How a trade executes

1. The app builds every leg client-side. Phoenix orders are immediate-or-cancel market orders with `minBaseUnitsToFill` set to the full size. Carry trades add Jupiter's swap instructions in front.
2. Everything is compiled into one v0 transaction. A Pairwright address lookup table ([`F9fF…3H1n`](https://solscan.io/account/F9fFDiK7mXCpvUreM3F6rorU7QbhFsrTWpKT26Sk3H1n)) holds the Phoenix and Flight accounts that every trader shares, which keeps transactions well under the 1,232-byte limit. Measured with builder routing: a 4-leg pair is 796 bytes (1,060 with a deposit in front), and carry trades are 973–1,116 bytes. If a Jupiter route is still too large, the app retries with simpler routes.
3. The transaction is simulated before the wallet is asked to sign. A leg that can't fill reverts the whole transaction (`OrderIocMinimumNotMet`). Insufficient margin is reported with the required and available amounts.
4. After confirmation, the app records the fill prices from Phoenix and the spot amount actually received, read from the confirmed transaction.

Orders are routed through Phoenix's Flight builder program at **2 bps**. That's Pairwright's revenue, collected on fills. The builder wallet's own trades skip routing, because Flight rejects self-routing.

## Mainnet proof

Live transactions on Solana mainnet from the test wallet:

| What | Transaction |
|---|---|
| $5 NVDAx carry open: buy spot and short NVDA in one transaction (684 bytes) | [2fGCkW…](https://solscan.io/tx/2fGCkWMxtTRSqCEMyPsfrgP5pB9VNyxqTWKtN7fqQ6V2MkRb3ijrrfFPUQhpNwbWoupqgTeipojwL3T2pqdGCMW4) |
| Same carry close: sell spot and reduce-only buy-back (673 bytes) | [5rPzxk…](https://solscan.io/tx/5rPzxkoMsSe8YCEqfEwgJQa3nbk4jdHwCWDTXmk7vyhzdyAHR9MNkpRS5ymNxgzjVyxtBGjubLHxqVs6UjB7849P) |
| Margin rebalance on a live $5 JitoSOL / SOL carry: sell 40% of the spot, reduce-only buyback of 0.04 SOL, deposit $2.47 into Phoenix, in one transaction (994 bytes) | [5RUp39…](https://solscan.io/tx/5RUp39jmBjBsWGZakffaJGeCyGr6c4KCUVeSUurUtmGq4SVuPABn9PQMiVRWQXumkFePXDEGxop1J6ZXsB61E6pB) |
| Flight builder registration at 2 bps | [ocNsjx…](https://solscan.io/tx/ocNsjxNbAK13esDmsTa8z7auAnHGCtui11fYo2SSgY8voLi5L9ZB8GmWWTfp9JmpSPCf6ud5VLWgbZ9v8cHXAJX) |
| Lookup table creation | [5S64N6…](https://solscan.io/tx/5S64N6apmRFf6Yxw7DRRwAZMnK1RtKYVVJuCHjYj5x1hoaA3sHqR1CZ3J1U47s8wT3g8WWvVtZTW4GaX9tez4bUw) |

The NVDAx carry round trip cost $0.0056 in trading costs plus 0.0016 SOL in network fees, and left no residual spot or position.

## Try the app

1. Install Node.js 22.13 or newer.
2. Set `SOLANA_RPC_URL` in `web/.env.local` to a Solana mainnet RPC endpoint. It is used only by the server-side `/api/rpc` proxy and never reaches the browser.
3. Run `npm run dev -- --port 3100` from `web`, then open [Pairwright locally](http://localhost:3100).

```sh
cd web
npm ci
cp .env.example .env.local
```

The markets, scanner, funding history, replay and indicative tickets work without a wallet. Execution needs a Solana wallet (Phantom, Solflare or Backpack), SOL for network fees, a Phoenix trading account (anyone outside restricted regions can create one at [phoenix.trade](https://phoenix.trade); no invite needed, and a referral code is optional) and enough margin. Opening a carry also needs USDC in the wallet for the spot purchase.

Optional settings:

- `NEXT_PUBLIC_PHOENIX_BUILDER`: the Flight builder authority. Set it to an empty string to disable routing.
- `NEXT_PUBLIC_PHOENIX_ALT`: overrides the lookup table.
- `PAIRWRIGHT_DATA_DIR`, `VAPID_SUBJECT`: needed for margin alerts. Run the server continuously with writable storage. It checks Phoenix snapshots every 15 seconds and sends a Web Push when free margin crosses below the chosen threshold.

## Reading the numbers

- **Funding** everywhere (scanner, carry ticket, pair ticket, Hedge Health) is the 7-day average of settled hourly payments, annualized. It comes from one Phoenix overview request covering all markets, which the server caches for 10 minutes. Phoenix's next-hour estimate is shown separately and never used in a yield, because on equity perps it swings by hundreds of percent annualized within a day (MSTR's estimate read 161% while its realized week was 2.5%). Funding changes every hour and can turn negative, at which point the short pays.
- **Net APR** subtracts the quoted round trip (swap in, swap out, Phoenix taker fees on both legs) spread over the chosen hold period. Spot pools with less than $50k of listed liquidity are hidden.
- **Carry APR** for JitoSOL adds its staking yield. Rates are on the spot purchase notional and exclude the margin capital posted on Phoenix.
- **Liquidation price** treats the account's other positions as fixed. It uses the maintenance ratio Phoenix reports for the account, or half the initial margin when the account has no positions. Phoenix makes the final margin decision.
- **Spot mapping:** a market is listed only if a Jupiter-verified token with the matching ticker (an xStock for equities) prices within 3% of the Phoenix mark. This rejected 21 lookalike tokens. Rebuild it with `python3 scripts/build-spot-map.py src/lib/phoenix/spot-map.json`.

## Verification

From `web`, run `npm run lint` and `npm run build`. With the app running on port 3100, these scripts check the trading paths. Only `carry-live.mts` and `funds-live.mts` send transactions.

| Script | What it does |
|---|---|
| `scripts/carry-sim.mts <address> [usd] [--pay-sol]` | Builds and simulates a carry open for each preset, and builds the matching closes |
| `scripts/carry-scan.mts [usd] [top]` | Ranks the scanner and prices the top rows with live quotes |
| `scripts/sim-legs.mts <address> SYM:side:usd … [--deposit usd]` | Simulates any pair or basket, optionally with a wallet → Phoenix deposit in front, and prints the transaction size and Phoenix's failure logs |
| `scripts/sim-funds.mts <address> deposit\|withdraw <usd>` | Simulates a standalone wallet ↔ Phoenix USDC transfer and prints its size and any Phoenix error |
| `scripts/carry-live.mts <PERP> <usd ≤ 10>` | **Sends real transactions.** Opens a small carry, reads Hedge Health on the live position, then closes it. Needs `PHOENIX_PRIVATE_KEY` |
| `scripts/funds-live.mts status\|deposit\|withdraw <usd ≤ 5>\|onboard` | **Sends real transactions.** Moves USDC between the wallet and Phoenix, or creates a Phoenix account for a new throwaway wallet funded with 0.02 SOL and sweeps the leftover SOL back. Needs `PHOENIX_PRIVATE_KEY` |

Prefix each with `APP_ORIGIN=http://localhost:3100 npx tsx`. The simulations only need a public address that has an active Phoenix account.

`spike/` holds the original feasibility scripts: atomic pair simulation, carry transaction fit, lookup table creation and Flight builder registration.

## Limitations

- Positions are tracked in the browser's local storage. Phoenix nets positions per market, so the app blocks opening a pair or carry in a market where the account already holds a position.
- Lot rounding leaves small hedge drift at tiny sizes, about 2.6% on a $5 NVDA carry.
- The mainnet carry round trip above was signed from a script. Scanner-opened carries are otherwise verified by simulation, so run a small browser-wallet round trip before relying on them.

## Built for

The Solana Perps & Prediction Markets hackathon. Everything in this repository was built during the event, in December 2026.
