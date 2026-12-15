# Pairwright

Pairwright is a trading terminal for hedged positions on Solana. It opens every leg of a trade in **one wallet-signed transaction**: either all legs fill in full, or none do and nothing is executed.

- **Pairs and baskets:** long one market and short another (two to four Phoenix perp legs), sized in USD.
- **Cash-and-carry:** buy a Solana spot token and short the matching Phoenix perp in the same transaction, then collect the perp's funding while price moves roughly cancel out.
- **Wallet Hedge:** cut the market risk of a whole wallet of Solana tokens without selling them. CoinGecko price history picks which Phoenix perp to short and how much, and shows how well that hedge held up on months it never saw.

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
| **Wallet Hedge** | Paste any Solana wallet, or connect your own. Every token is priced and checked with CoinGecko data. Pairwright finds the Phoenix perp that best offsets the wallet's daily moves, sizes the short, and reports how much risk it removed on held-out months. It compares holding, hedging and selling, lists the holdings the hedge can't help with, and opens the short with one signature. See [Wallet Hedge](#wallet-hedge). |
| **Replay and alerts** | A seven-day carry replay that needs no wallet. Optional Web Push alerts fire when free margin drops below a threshold. |

### Why Hedge Health matters

The spot side of a carry sits in the wallet, and Phoenix only sees the short. When the price rises, the spot gains in the wallet while the short loses margin on Phoenix. A position can be fully hedged in dollar terms and still be liquidated. Pairwright shows the liquidation distance before opening: it warns below 30% and blocks below 15%. It then keeps monitoring the open position.

## Wallet Hedge

Most Solana tokens have no perp, so a holder who wants less risk usually has to sell into a thin pool. Wallet Hedge offers another way: keep the tokens and short a liquid Phoenix perp that moves with them.

A single long-tail token is usually a poor fit for this. Most of its moves are its own, and no perp tracks them. A wallet of many tokens is different: their individual moves partly cancel out, and what remains follows the market. Wallet Hedge works on the whole wallet and says plainly which holdings it can't help with.

![Wallet Hedge on a 14-token wallet: SOL short recommended, 71% less daily variance in the latest held-out month](docs/screens/wallet-hedge-overview.webp)

**How it works** (`/hedge`, API `GET /api/hedge?owner=…`):

1. **Holdings.** Reads the wallet's native SOL and every SPL and Token-2022 balance, and prices each one with CoinGecko.
2. **Quality filters.** Stablecoins are set aside. A token is left out of the measured basket if it has under $10k of DEX liquidity, a median daily volume under $5k, or a stale price on more than 25% of the last 90 days. Stale prices matter because a dead token quoted in SOL "tracks" SOL perfectly and would fake a great hedge. Tokens with under 121 days of history are left out too. Each exclusion is shown with its reason.
3. **Candidates.** The basket's daily returns, weighted by current value, are regressed on nine Phoenix perps: SOL, BTC, ETH, kBONK, FARTCOIN, PUMP, JUP, JTO and RAY. The size of the short is beta × basket value.
4. **Held-out test.** Over three rolling months, the hedge is chosen and sized on 90 days of data, then scored on the following 30 days it never saw. The score is `1 − variance(hedged returns) / variance(unhedged returns)`. A hedge is recommended only if the median held-out month removed at least 25% of daily swings and no month made the basket riskier. Otherwise the page says "Not recommended" and still shows the numbers.
5. **Per holding.** For each token: its beta, its own held-out result, its share of the risk left after hedging, and a sell quote from Jupiter. CoinGecko security data is shown alongside: mint and freeze authority, top-10 holder share and trust score. When Phoenix lists the token itself, Pairwright says to hedge it directly.
6. **Ticket and monitoring.** The short opens through the same simulate-sign-confirm flow as pairs, with an optional USDC deposit in the same transaction. Afterwards Pairwright re-reads the wallet each minute. It shows the basket value against the short, the drift from the target size, and the P&L of each side.

**Results on real wallets** (Dec 15, 2026). The wallets are active traders found through CoinGecko's pool-trades endpoint. Each figure is the share of daily variance the hedge removed in held-out months:

| Wallet | Measured holdings | Hedge | Held-out months (newest first) | Median single-token result |
|---|---|---|---|---|
| `5icDGB…` | 18 tokens, $9.9k | SOL, β 0.77 | 72%, 38%, 80% | 30% |
| `GczJwr…` | 14 tokens, $12.1k | SOL, β 0.87 | 71%, 48%, 46% | 25% |
| `GRa9Wb…` | 15 tokens, $4.6k | SOL, β 0.77 | 78%, 36%, 35% | 25% |
| `HYN99R…` | 4 tokens, $19.8k | FARTCOIN, β 0.74 | 68%, 56%, 72% | 61% |
| `5g1mPD…` | 24 tokens, $2.1M | SOL, β 0.98 | 98%, 90%, 94% | 63% |
| `89sAtu…` | 11 tokens, $0.9k | **not recommended** | −413%, −59%, 43% | 26% |

The last wallet holds one token (CRIME) with a beta of 5 that accounts for 92% of the risk left after hedging, so no perp works for it. This is the case the held-out test is there to catch.

These are risk measurements, not performance claims. They exclude funding, fees and slippage, which the ticket shows separately. The windows overlap in market regime, and correlations can break.

| Per-holding results and token risk | A wallet the held-out test rejects |
|---|---|
| ![Holdings table with beta, held-out verdict, residual risk share, Jupiter sell cost and CoinGecko token-risk flags](docs/screens/wallet-hedge-holdings.webp) | ![Not recommended: the hedge made the basket riskier in 2 of 3 held-out months](docs/screens/wallet-hedge-unreliable.webp) |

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
| Wallet Hedge open: short 103 FARTCOIN ($5.90) against the test wallet's $12 SOL and JitoSOL basket | [5xqTZb…](https://solscan.io/tx/5xqTZbgENDTYQoQkgW7xxNeobGzsHkkaDyT9FpQQ7NvuWtcFHF8rJKt9X458ZAiHmGLwpdDJPJCe4pvi9uMDEwPf) |
| Same hedge close: reduce-only buy-back of 103 FARTCOIN | [5GuLwp…](https://solscan.io/tx/5GuLwp1UE7HANFnhgxem8rywfdqgVYz3r8yaDFWg4RMgcysGkKuqKamge4TqkXDRU94aRKJZQobi89dC2TyZt6iL) |

The NVDAx carry round trip cost $0.0056 in trading costs plus 0.0016 SOL in network fees, and left no residual spot or position.

The Wallet Hedge round trip went through the app itself: `/hedge`, the hedge ticket, the review dialog's simulation, and the open-hedge card's Close button. A Wallet Standard test wallet driven by Playwright signed both transactions, with the key kept outside the page. Trading fees were about $0.002 each way, plus 0.00002 SOL in network fees per transaction.

## Try the app

1. Install Node.js 22.13 or newer.
2. Set `SOLANA_RPC_URL` in `web/.env.local` to a Solana mainnet RPC endpoint. It is used only on the server and never reaches the browser.
   Set `COINGECKO_API_KEY` to a CoinGecko Pro or Analyst key, which Wallet Hedge needs. The token OHLCV endpoint is not on the free Demo plan. Like the RPC URL, the key is read only by server routes.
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

## How CoinGecko API is used

CoinGecko is the data source for Wallet Hedge. Without it there is no price, no history and no hedge. Every call runs on the server (`web/src/lib/server/coingecko.ts`). Each response is cached in memory for 1 minute to 6 hours, depending on the endpoint, and requests are rate limited. The key never reaches the browser.

| Endpoint | What Pairwright uses it for |
|---|---|
| `GET /onchain/networks/solana/tokens/multi/{addresses}` | Price, symbol, decimals, logo, liquidity (`total_reserve_in_usd`) and 24h volume for every token in the wallet, 50 per call. Also re-prices an open hedge's basket. |
| `GET /onchain/networks/solana/tokens/{address}/ohlcv/day?include_empty_intervals=true` | 180 days of daily closes and volume per token, used for the beta fit, the held-out test and stale-price detection. Empty days are kept as zero-volume days so stale prices show up. |
| `GET /coins/{id}/market_chart?interval=daily` | Daily SOL, BTC and ETH prices, used for those hedge candidates and for the wallet's native SOL. |
| `GET /onchain/networks/solana/tokens/{address}/info` | Mint and freeze authority, holder count, top-10 holder share, GT score and honeypot flag. |

CoinGecko data is credited as "Data provided by CoinGecko" wherever it is shown.

## How Solana is used

- **Reads:** the wallet's native SOL and its SPL Token and Token-2022 accounts (`getBalance`, `getTokenAccountsByOwner`), through a server-side RPC endpoint.
- **Writes:** every trade is a Solana transaction the user's wallet signs. A Wallet Hedge is a Phoenix perp short, optionally preceded in the same transaction by a USDC deposit into Phoenix. Pairs and carries put several Phoenix orders, plus a Jupiter swap for carries, into one atomic transaction. Transactions are simulated before signing.
- **Quotes:** Jupiter sell quotes price the "sell everything instead" alternative.

## Verification

From `web`, run `npm run lint` and `npm run build`. With the app running on port 3100, these scripts check the trading paths. Only `carry-live.mts` and `funds-live.mts` send transactions.

| Script | What it does |
|---|---|
| `scripts/carry-sim.mts <address> [usd] [--pay-sol]` | Builds and simulates a carry open for each preset, and builds the matching closes |
| `scripts/carry-scan.mts [usd] [top]` | Ranks the scanner and prices the top rows with live quotes |
| `scripts/sim-legs.mts <address> SYM:side:usd … [--deposit usd]` | Simulates any pair or basket, optionally with a wallet → Phoenix deposit in front, and prints the transaction size and Phoenix's failure logs |
| `scripts/sim-funds.mts <address> deposit\|withdraw <usd>` | Simulates a standalone wallet ↔ Phoenix USDC transfer and prints its size and any Phoenix error |
| `scripts/hedge-check.mts [wallet]` | Checks the hedge maths on synthetic series with a known beta: the fit, the held-out variance reduction, walk-forward selection, basket beta, the residual-risk split and the ticket arithmetic. With a wallet, it also prints the live `/api/hedge` analysis |
| `scripts/carry-live.mts <PERP> <usd ≤ 10>` | **Sends real transactions.** Opens a small carry, reads Hedge Health on the live position, then closes it. Needs `PHOENIX_PRIVATE_KEY` |
| `scripts/funds-live.mts status\|deposit\|withdraw <usd ≤ 5>\|onboard` | **Sends real transactions.** Moves USDC between the wallet and Phoenix, or creates a Phoenix account for a new throwaway wallet funded with 0.02 SOL and sweeps the leftover SOL back. Needs `PHOENIX_PRIVATE_KEY` |

Prefix each with `APP_ORIGIN=http://localhost:3100 npx tsx`. The simulations only need a public address that has an active Phoenix account.

`spike/` holds the original feasibility scripts: atomic pair simulation, carry transaction fit, lookup table creation and Flight builder registration.

## Limitations

- Positions are tracked in the browser's local storage. Phoenix nets positions per market, so the app blocks opening a pair or carry in a market where the account already holds a position.
- Lot rounding leaves small hedge drift at tiny sizes, about 2.6% on a $5 NVDA carry.
- The mainnet carry round trip above was signed from a script. Scanner-opened carries are otherwise verified by simulation, so run a small browser-wallet round trip before relying on them.
- Wallet Hedge analyses the 25 largest holdings and needs 121 days of history per token. Its basket weights are today's holdings, so tokens bought or sold during the test months are not modelled. A Phoenix market that already holds a position can't be used for a new hedge, for the same netting reason as above.

## Built for

- **Solana Perps & Prediction Markets hackathon** (Dec 2026): Pairwright itself, built Dec 5–10, 2026. That covers pairs and baskets, cash-and-carry, the carry scanner, Hedge Health, margin rebalance, Phoenix account and funds, and sharing.
- **Long Tail hackathon by CoinGecko and Superteam** (Dec 1–15, 2026, Trading & Financial Markets track): **Wallet Hedge**, built Dec 15, 2026. It is new and separate from the features above:
  - the `/hedge` page and its components;
  - `GET /api/hedge` and `/api/hedge/basket`;
  - the CoinGecko client (`web/src/lib/server/coingecko.ts`);
  - the wallet analysis (`web/src/lib/server/wallet-hedge.ts`);
  - the hedge maths and ticket helpers (`web/src/lib/hedge/`);
  - `web/src/hooks/use-wallet-hedge.ts`;
  - `scripts/hedge-check.mts`;
  - the hedge record kept with the existing review flow.

Everything in this repository was built in December 2026, inside both events' windows.
