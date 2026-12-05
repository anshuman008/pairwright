# Pairwright

**Trade long/short pairs on Phoenix. Both legs settle in one Solana transaction.**

Open with a trader's question: “Will NVIDIA outperform AMD?” The answer takes two positions. Funding, fees, sizing and entry prices determine the actual profit. Put the relative-price chart next to a single ticket, let the trader inspect both fills, and give them one wallet approval for the open. Closing the pair uses a second, independent atomic transaction.

## Name

| Candidate | Why it fits |
| --- | --- |
| **Pairwright** | Pick. “Pair” explains the product in the first syllable. “Wright” suggests assembling the two sides of a trade. |
| Spreadstitch | Describes joining the two sides, though “spread” can also mean bid/ask. |
| Ratio Loom | Evokes the relationship on the chart, though the name takes longer to connect to trading. |

Screened all three on December 5, 2026 IST. Exact-name web searches surfaced no obvious crypto product using the full names. An exact case-insensitive name check found zero matches among 9,182 protocol records and 21,071 coin records. This is a working hackathon name. [DeFiLlama protocol catalog](https://api.llama.fi/protocols) · [CoinGecko coin catalog](https://api.coingecko.com/api/v3/coins/list)

## Two routes

| Route | Primary question | Primary action |
| --- | --- | --- |
| **Trade** `/` | What relationship am I buying, and what does it cost? | Review pair → Open pair in wallet |
| **Positions** `/positions` | How is my pair performing, and can I exit it together? | Review close → Close pair in wallet |

Default to long NVDA / short AMD. A visitor can change symbols, size the trade, explore ideas and inspect prices before connecting. Three ideas sit below the chart. “View all 10” opens a gallery dialog on the same route. Selecting an idea loads a draft and returns focus to the ticket. Only explicit wallet approval submits an order. The market picker, gallery, review and receipt reuse a single dialog shell.

### Trade · desktop

```
┌ Pairwright       Trade   Positions                 Solana mainnet   [Wallet] ┐
│ Pair terminal                                                PHOENIX PERPS  │
│ ┌───────────────────────────────────────────┐ ┌───────────────────────────┐ │
│ │ NVDA / AMD  [Equities]                    │ │ Order ticket     2 / 4 legs│ │
│ │ ↗ Long NVIDIA           ↘ Short AMD       │ │ ↗ LONG       Mark $180.00  │ │
│ ├───────────────────────────────────────────┤ │ [NVDA ⌄]         [500 USD] │ │
│ │ MARK PRICE RATIO          [7D][30D][90D]   │ │ ↘ SHORT      Mark $160.00  │ │
│ │ 1.1250  +4.17%                            │ │ [AMD  ⌄]         [500 USD] │ │
│ │                         ╱╲_╱╲___ 1.125    │ │ + Add leg   Slippage 0.50% │ │
│ │           ╱╲__╱╲__╱╲___╱                  │ │ ─╲                         │ │
│ │     __╱╲_╱                                │ │ ─╱─□ One atomic transaction│ │
│ │ Nov 04                           Dec 04   │ │ Gross notional   $1,000.00 │ │
│ ├─────────────┬──────────────┬──────────────┤ │ Est. opening fees    $0.35 │ │
│ │ 30D corr.   │ 30D low      │ 30D high     │ │ Est. initial margin $75.00 │ │
│ └─────────────┴──────────────┴──────────────┘ │ Net funding / day   +$0.06 │ │
│ Pair ideas                       View all →  │ Free collateral    $420.00 │ │
│ [SOL / ETH] [COPPER / GOLD] [QQQ / SPY]     │ [Review pair             →]│ │
│                                              └───────────────────────────┘ │
└────────────────────────────────────────────────────────────────────────────┘
```

**Mobile.** Brand and wallet on row one, Trade and Positions on row two. Below 761 px use chart → ticket → ideas in reading order. Keep the ratio, period switch and current-price label visible. The chart shrinks to 148 px, with three date labels. Show legs vertically with the USD input beside each symbol. Use an in-flow full-width CTA, so the keyboard cannot cover a fixed buy button. Dialogs become full-width bottom sheets with a scrollable body, safe-area padding and a reachable primary action. With four legs, let the page and sheet scroll.

**Ticket mechanics.** Start at $500 each as editable targets. Changing one amount leaves the others alone. Each side must have at least one unique active symbol. “Add leg” asks for Long or Short, then a market. Show a remove control on optional legs. A side's last remaining leg can be replaced. At four, replace Add with “4-leg limit”. Group same-side legs together. For multi-leg headers use compact groups, e.g. “NVDA + MSFT / AMD + INTC”, and wrap at the slash. The slippage figure is the enforced per-leg limit supplied by the builder. Show the configured value read-only for the hackathon. A changed limit requires a new quote.

**Review sheet.** Title “Open NVDA / AMD?” with one row per leg showing side, symbol, rounded base size, estimated USD notional and worst permitted fill price. Display fees, margin, per-leg slippage, estimated network cost in SOL if available and the join symbol. End with “Open pair in Solflare” or “Open pair in Phantom” and “Back to edit”. Call `openPair({legs:[{symbol,side,usd}]})` once after review. Wallet signature and confirmation occupy the same sheet. For a close, reverse the actions, show the exact remaining base quantities and estimated closing fees, then invoke `closePair(pairId)` once. “Close pair” always means all remaining grouped legs.

### Positions · desktop

```
┌ Pairwright       Trade   Positions                     Mainnet   [Wallet] ┐
│ Positions                                                                 │
│ Account collateral       Free collateral       Open pairs on this device   │
│ $420.00                  $344.65                1                          │
│ ┌ Pair               Mark PnL       Funding       Entry → now      Action ┐│
│ │ ↗ NVDA / ↘ AMD     +$12.60        +$0.18        1.0980 → 1.1250  Close  ││
│ │ ▾ Leg details                                           Opening tx ↗    ││
│ │ Side   Market   Size     Entry      Mark     Mark PnL   Accrued funding  ││
│ │ ↗ Long NVDA     …        …          …        …          …               ││
│ │ ↘ Short AMD     …        …          …        …          …               ││
│ └─────────────────────────────────────────────────────────────────────────┘│
│ Other Phoenix positions          [symbol · signed size · open in Phoenix]  │
└────────────────────────────────────────────────────────────────────────────┘
```

Account totals come from Phoenix. Pair count covers this wallet and account on this browser. Expand a row in place to see legs, actual opening fees when available and the opening transaction. Close opens review. Once confirmed, display the close receipt with explorer link, then remove the open row after account reconciliation. Empty state “No open pairs on this device.” Action “Build a pair”. On phones, show a card with pair symbols and mark PnL first, funding and ratios in a two-column definition list, then Details and Close pair. Expanded legs use stacked label/value rows.

**Ownership and recovery.** Key local groups by cluster, wallet, Phoenix account and confirmed opening signature. Save the draft and pending signature across reloads, then reconcile against chain confirmation and the account before recording fills. Use confirmed fill quantities and prices for the group. Phoenix can net positions by symbol. For this build, block opening a leg that overlaps an existing position or pending group on this account. Check again during review. If external trades change a grouped quantity or direction, mark it “Position changed on Phoenix”, show the actual quantities and disable grouped close until reconciled. Ungrouped exposure stays visible under Other Phoenix positions. A fresh device can show the account without inventing pair history.

## Build inventory

| Component | Responsibility and inputs | States |
| --- | --- | --- |
| AppHeader / WalletControl | Active route, cluster, wallet adapter, public key and Phoenix account status. Wallet menu exposes disconnect. | Disconnected, connecting, connected, account loading, activation required, unavailable |
| PairHeader / RatioPanel | Ordered sides, names, classes, marks, history, window, as-of time. Period buttons update the series and all period statistics together. | Pair, weighted sides, loading, fresh, stale, gaps, unsupported history |
| LegEditor | Side, symbol, mark, USD string, lot precision, active status, session metadata and validation. Preserve intermediate decimal input while typing. | Empty, editing, priced, bounded, invalid, below one lot, locked during signing |
| MarketPicker | Search symbol or name, filter by API asset class, exclude selected symbols. Show mark and applicable leverage tier. | Loading, results, no match, inactive, conflicting account position, fetch failed |
| OrderTicket / EstimateRows | Ordered legs, free collateral, builder limits, rounded quote, funding, fee and margin estimates. | Incomplete, quoting, ready, blocked, stale, pending |
| AtomicJoin | Paths from leg sides to a single receipt square. Accessible sentence reflects leg count and operation. | Outline before send, pending square, one check on success, open outline on revert |
| IdeasGallery | Ordered preset definitions, active market map, current draft. First three cards on Trade, all ten in dialog. | Available, missing/inactive market, selected. Load replaces the editable draft. |
| ReviewReceipt | Intent, quote, wallet name, tx state, signature, decoded failure, callback for refresh and retry. | Review, building, signing, submitted, confirmed, known failure, unknown outcome |
| AccountSummary / PairRow | Account snapshot, stored fills, marks, funding since entry, grouping integrity, opening signature. | Empty, matched, expanded, closing, externally changed, ungrouped |
| DialogShell | Title, opener, content, focus trap, Escape handler, live status and primary action. | Centered desktop dialog, bottom sheet on mobile. Dismissing a receipt keeps pending status accessible. |

## Quotes, chart and accounting

The reference HTML is a regular-session, connected, hypothetical snapshot. All its numbers and its history are fixture data. Production must consume Phoenix or the supplied history hook. The catalog returned 115 symbols on December 5 IST. NVDA and AMD both had three base-lot decimals, a 0.00035 taker fee, and first-tier leverage of 20× and 10× respectively. Refresh tradability and use the tier for the actual size. The catalog includes `marketStatus`, `commodityMetadata`, `baseLotsDecimals` and `leverageTiers`. [Phoenix exchange metadata](https://perp-api.phoenix.trade/v1/view/exchange) · [Example NVDA mark endpoint](https://perp-api.phoenix.trade/v1/market/NVDA/mark-price)

| Field | Implementation rule |
| --- | --- |
| Price ratio and change | For one long A and one short B, use mark A / mark B in common quote currency. $180 / $160 = 1.1250. A rising line means the long side gained relative to the short. Selected-window change = 100 × (last / first − 1). 1.0800 to 1.1250 gives +4.17%. Format four decimals, increasing precision for small ratios. |
| Four-leg or three-leg index | Within each side normalize target USD weights to sum to 1. For each side compute the weighted sum of each price divided by its first synchronized window price. Chart 100 × long-side index / short-side index. Label “Relative index · starts at 100”. Weights stay fixed at the window baseline. Editing sizes recomputes the index. |
| Correlation | Pearson correlation of matched daily log returns of the two sides over the selected window. Align to UTC timestamps, use matching consecutive daily observations, skip gaps and require at least five paired returns and nonzero variance. Show sample count in tooltip. Display signed coefficient to two decimals. |
| History quality | Use the same price basis for both sides and identify the source. Plot matched timestamps, break the line at gaps, and show the actual latest observation time on hover. Compute window change only with endpoints covering the window. Show current live ratio separately if marks are newer than the history. Missing history leaves the live mark ratio and ticket usable. |
| Per-leg and gross notional | Show positive USD inputs and explicit directions. Gross target = sum of absolute target notionals. For execution, convert to base lots using the builder's rounding, then recompute notionals. Example at mark: $500 long → 2.777 NVDA ($499.86), $500 short → 3.125 AMD ($500). Review shows executable quantities. |
| Fees | Opening taker fees = sum of absolute rounded leg notionals × each market's taker rate. About $0.35 here. Round once for display. Exclude future close fees. Show any Solana network/priority fee separately in SOL at review and indicate wallet estimate if unavailable. |
| Required margin | Prefer account-aware preflight. A preview estimate for new positions sums rounded notionals divided by applicable tier leverage. Here about $25 + $50 = $75. Fees are separate. Revalidate margin, fees and free collateral at the final quote. Never imply capital is limited to that margin. |
| Estimated daily carry | Normalize rates to a daily fraction using the feed's documented rate period. If positive means longs pay shorts, sum −sideSign × current leg notional × daily rate, with +1 for long and −1 for short. Show positive as received, negative as paid. Fixture daily rates +0.008% NVDA and +0.020% AMD yield about +$0.06/day. Projected carry varies. Unknown rate or period → “Unavailable”. |
| Pair PnL after open | Label the headline “Mark PnL”. Sum signed filled quantity × (current mark − actual entry) across legs. Accrued funding since entry appears alongside, signed by cash flow. If using Phoenix uPnL, verify its funding treatment before combining. Display paid fees separately. Pair PnL in USD comes from positions, never from multiplying ratio change by gross notional. |
| Entry vs current | Two legs use actual fill-price ratio at entry and current mark ratio now. For weighted sides use entry fills as baselines, entry weights fixed, entry index 100.00, current index recalculated with those weights. The Positions index always stays anchored to entry. |
| Accrued funding | Sum funding cash flows attributable to the group since the confirmed opening fill. Persist a baseline for any cumulative account counter. Show “Funding history unavailable” if attribution or baseline is missing. |

### State copy and actions

Put leg-specific validation inside the leg. Put account issues above the ticket CTA. Keep transaction state inside the review sheet and announce changes with a polite live region. Only a confirmed on-chain outcome earns a check. Keep input intact after recoverable failures.

| Trigger | Exact copy | Action / behavior |
| --- | --- | --- |
| No wallet | “Connect a wallet to open this pair.” | **Connect wallet** → Solflare or Phantom. Retain draft after connection. |
| Account lookup pending / failed | “Checking your Phoenix account…” / “Phoenix account unavailable. Try again.” | Disable submit during lookup. Retry failed request before deciding activation is required. |
| No active Phoenix account | “Activate this wallet on Phoenix to trade. Access requires an invitation and depends on your region.” | **Activate on Phoenix ↗**, then **Check activation** on return. [Phoenix](https://phoenix.trade) |
| Known region restriction | “Phoenix trading is unavailable in your region.” | Keep browsing enabled, disable open/close submission per eligibility response, link to Phoenix access information. |
| Insufficient collateral | “This pair needs about $75.35 including opening fees. You have $60.00 free. Reduce size by editing the legs, or add collateral on Phoenix.” | Disable review until the estimate fits. Use actual account numbers. |
| Under one lot | “This size rounds to 0 lots. Enter at least {minUSD} for {symbol} at the current mark.” | Focus the amount. Derive threshold from the builder's minimum lots and mark, round the displayed USD minimum up to input precision. |
| Empty, duplicate or missing side | “Enter a positive USD amount.” / “AMD is already in this pair.” / “Choose at least one long and one short.” | Inline guidance, disable review. Keep distinct symbols across all legs. |
| Symbol overlap | “Your Phoenix account already has an AMD position. Choose another market to track this pair separately.” | Disable that symbol in picker and recheck before sign. |
| Equity closed period | “NVDA is trading after hours. Phoenix bounds its price to ±5% of the session reference. Your 0.50% slippage limit still applies.” | Amber strip inside affected leg and repeat in review. Use venue session flag, reference and current band. When the venue defines the band as 1 / max leverage, 20× gives 5%. Show dollar bounds only with a known reference. Closed-period status alone permits trading. |
| Halted or unavailable leg | “AMD is unavailable for trading. Choose another market.” | Block submission. Hide unavailable presets from featured cards and explain in full gallery. |
| Missing / stale marks | “Waiting for a fresh AMD quote.” | Keep old values with as-of time, disable review until the execution quote is fresh. If quote changes outside reviewed limits, request a new review. |
| Missing history | “30-day history unavailable for this pair.” | Keep the active period visible. Dash the missing statistics. Try another supported period. Never substitute a simulated line in production. |
| Review / build | “Review all 2 legs.” → “Building one transaction for 2 legs…” | Show actual rounded sizes and limits. Lock repeat submission. |
| Signing | “Approve one transaction in Solflare to open both legs.” | Use connected wallet name and action verb. Approval dismissed → “Signature canceled. Your draft is ready.” **Back to review**. |
| Submitted / confirming | “Submitted. Waiting for Solana confirmation…” | **View on Solscan ↗** once a signature exists. Preserve pending state across refresh and wallet changes. |
| RPC timeout / ambiguous status | “Confirmation is taking longer. Check the transaction before retrying.” | **Check status** and Solscan. Look up the existing signature until definitive or provably expired. Never resubmit on a timeout alone. |
| Confirmed open / close | “Pair opened. Both legs filled in one transaction.” / “Pair closed. Both legs settled together.” | **View positions** and Solscan. For three or four legs say “All {n} legs”. Reconcile actual fills, then refresh balances. |
| Confirmed fill-limit revert | “Pair protected. AMD couldn’t fill in full within your limit, so neither leg opened.” | Neutral blue receipt with empty join square. **Refresh quote**. For close: “Your pair stays open. Neither leg closed.” A submitted failed transaction can still incur a network fee. |
| Preflight fill failure | “Pair protected. This quote can’t fill every leg within your limits.” | “Nothing was submitted.” **Refresh quote**. Name the leg only if the builder identifies it. |
| Other definitive failure | “Transaction failed. Your pair was unchanged.” | **Review again** after reconciliation. Show the venue reason and explorer link when available. Use this copy only for a known failure. |
| External change / missing local group | “Position changed on Phoenix. Review leg sizes before closing.” / “These positions have no saved pair on this device.” | Show actual account legs and **Open in Phoenix ↗**. Disable unsafe grouped close. |

## Pair ideas

Theses are hypotheses the trader can express. The numerator always takes the long side. Populate the three featured tiles in the reference order. In the gallery show an explicit Long and Short column beside each thesis. Selecting a two-leg idea sets $500 per side. For a multi-leg idea split $500 equally within each side, keeping gross target at $1,000. All symbols below were present in the live catalog. Recheck active status at load. [Phoenix markets](https://perp-api.phoenix.trade/v1/view/exchange)

| Idea | Long | Short | One-line thesis |
| --- | --- | --- | --- |
| Network activity | SOL | ETH | Express a view that Solana activity will support SOL more than Ethereum activity supports ETH. |
| Industrial metals | COPPER | GOLD | Copper could lead gold if industrial demand strengthens relative to demand for reserves. |
| Index leadership | QQQ | SPY | Nasdaq leaders could gain more than the broader US large-cap index. |
| Accelerator rivalry | NVDA | AMD | NVIDIA could capture a larger share of incremental accelerator demand than AMD. |
| Chip transition | NVDA | INTC | Demand for accelerated computing could favor NVIDIA over Intel. |
| Trading venues | COIN | HOOD | A crypto-led trading cycle could lift Coinbase more than Robinhood's broader brokerage business. |
| Euro vs sterling | EURUSD | GBPUSD | A stronger euro versus sterling would lift the ratio of their dollar quotes. |
| Memory vs processors | MU | INTC | Memory pricing could recover faster than demand for Intel processors. |
| Precious metals | SILVER | GOLD | Silver's industrial exposure could give it an edge over gold in a manufacturing recovery. |
| AI infrastructure | NVDA + MSFT | AMD + INTC | Pair NVIDIA and Microsoft's accelerator and cloud exposure against a competing chipmaker portfolio. |

## Visual and implementation contract

**Canvas.** Use the sibling HTML as the pixel reference. At 1400 px the shell has 46 px side gutters, a 65 px header, an 18 px column gap and roughly 2:1 chart-to-ticket width. Cap the shell at 1512 px. Under 961 px use 16 px gutters and a 325 px ticket until the 760 px stacking breakpoint. Keep the chart left and the ticket right. Put the fees and the CTA within the same panel.

| Token | Value | Use |
| --- | --- | --- |
| canvas / panel / inset | `#0C1015` / `#11171E` / `#171E27` | Page, analytics/ticket, leg controls |
| border / input border | `#2B3541` / `#3A4655` | Quiet panel divisions, stronger editable fields |
| text / secondary | `#EFF3F8` / `#A2AEBD` | Main values and readable labels |
| action / ink on action | `#98BDFF` / `#101924` | Primary button, ratio line, focus ring and receipt outline |
| long / short | `#79DFB0` / `#FF9D9F` | Always pair color with ↗ Long or ↘ Short. Gains/losses also carry signs. |
| session warning | `#F4C477` on `#2B241B` | Price-band and stale-data notices with text and icon |

Use system sans for controls and headings and system monospace with tabular numerals for prices, sizes, addresses and units. Desktop pair heading 28–44 px, page title 26, ratio 31, section heading 18, body 14, supporting text 12–13, scales and chart labels 11. Spacing primitives 4/8/12/16/20/24/32 px. Panel radius 9, leg radius 6, controls 4–5. Numeric alignment is right for costs and legs. USD to cents, SOL fee with enough decimals to see cost, correlation to two decimals. Never abbreviate small funding as $0.00 when a meaningful fraction of a cent is available.

**Signature.** Green and red paths converge into one square. Render as a tiny inline SVG with the leg count next to it. Additional leg paths join the same square. During confirmation pulse the square only. On confirmation replace its outline with one check and a link to the single transaction. Under reduced motion change the static label. Avoid per-leg progress ticks, which would imply partial settlement.

**Chart.** A 2 px ice-blue line, low-opacity flat fill, subtle dashed horizontal grid, right-hand axis, last-value pill and UTC dates. Suppress axis labels that collide with the pill. Crosshair shows timestamp, both side values and ratio. Provide an equivalent text summary for screen readers. Use 7D / 30D / 90D with pressed state. Desktop plot 186 px, large desktop 215 px, phone 148 px. The series color stays consistent when the window return turns negative.

**Stack.** Next.js App Router with a shared header/layout, Tailwind v4 theme variables for the tokens and client components for wallet, quotes and transactions. Use the scaffold's wallet adapter for Phantom/Solflare. Use native inputs, buttons and a single native dialog with focus restoration. No full design system dependency is needed for two routes. Use Lightweight Charts v5 with one AreaSeries, a ResizeObserver, timestamps in seconds and required TradingView attribution. Its crosshair, date scale and price scale cover the main interaction without a charting workstation. The static mock draws the same silhouette in SVG. [React integration](https://tradingview.github.io/lightweight-charts/tutorials/react/simple) · [Area series](https://tradingview.github.io/lightweight-charts/examples/series-types/area) · [License and attribution](https://github.com/tradingview/lightweight-charts#license)

**Two-engineer cut.** Day one: engineer A builds layout, chart with unavailable-history state, picker and ideas. Engineer B builds wallet/account gates, quote/rounding validation, atomic open/close and signature recovery. Day two: connect review, receipts, persisted groups and Positions. Rehearse a successful open, a protected fill failure and a close. Ship unavailable analytics as explicit empty states if the research feed falls short. Keep real marks and the actual transaction path in the demo.

## Three-minute judge walkthrough

| Time | On screen | Narration / action |
| --- | --- | --- |
| 0:00–0:20 | Trade, NVDA / AMD and the two directions in frame | “Suppose I think NVIDIA will outperform AMD. I want to own that difference. If I buy one leg and the hedge misses, I’m left trading the direction of a single stock.” |
| 0:20–0:45 | Hover ratio, switch 7D to 30D, point to correlation | “Up means NVIDIA is gaining against AMD. These two marks come from Phoenix. The ratio tells me about relative performance. The ticket tells me how much exposure I’m actually taking.” Use a period with verified history, or show the live ratio and explain the marks. |
| 0:45–1:10 | Set matched, preflight-tested small sizes. Review side, quantity, fee, carry and initial margin | “Here’s the same dollar target on both sides. I can see the rounded contracts, the cost to enter, and whether funding pays or costs me at current rates. Each leg has its own fill limit.” Show closed-period bands if active. |
| 1:10–1:40 | Select Open pair. Capture Solflare approval, confirmation and the real Solscan transaction | “Solflare asks me to sign once. Both Phoenix orders are inside this Solana transaction.” Zoom into the one signature and the instructions for both markets, then back to the confirmed fill quantities. |
| 1:40–2:05 | Replay a captured known fill-limit revert, clearly labeled “Recorded failed open”. Show its receipt and unchanged account sizes | “On this attempt, one leg couldn’t fill within the limit. The transaction reverted. Neither position opened, so there’s no stray hedge to unwind.” If only preflight evidence exists, label it “Preflight” and say the builder stopped submission. |
| 2:05–2:35 | Positions, expand group, show entry/current ratio, mark PnL and accrued funding. Review and close via Solflare | “I manage this as one pair. I can inspect each leg and close the exact filled sizes together.” Show the separate closing signature and the refreshed positions. |
| 2:35–3:00 | Gallery → AI infrastructure → four legs feeding one receipt square | “The same ticket handles four legs when a thesis needs them. Two stocks against two peers, signed by my wallet. Pairwright brings long/short pairs to Phoenix with all-or-nothing execution on Solana.” End on the four-leg review without submitting another trade. |
