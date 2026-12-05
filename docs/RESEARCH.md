# Pear for Solana — Phoenix perps integration research

## TL;DR

- **Chart:** Fetch `/v1/candles_v2/{symbol}` directly from the browser. All four markets returned 90 complete daily bars and 2,160 complete hourly bars. Join by UTC bucket time and chart `markClose`.
- **Carry:** Use `stats/latest.current_funding_rate / 100` as the estimated hourly fraction. For settled history, use `fundingAmountPerUnit` directly for dollar carry. The raw overview field `fundingRate` used **different scales for SOL/ETH and NVDA/AMD** throughout the sampled week.
- **Revenue:** Flight works with a user-owned wallet and an atomic basket. Unsigned mainnet simulations passed with two, three and four wrapped orders. The four-leg packet used **1,184 of 1,232 bytes**. A deliberately unfillable second leg reverted through Flight. A builder with an existing eligible trader account needed **0.001752520 SOL** in the registration simulation, including the base transaction fee.
- **Grouping:** Persist confirmed opening signatures and exact signed lots per leg, scoped by wallet and network. Use trade history by signature for recovery. In the MVP, reserve each symbol for one open pair and disallow pre-existing exposure in it. Phoenix nets positions by market, and the live exchange gates additional cross portfolios.
- **Risk:** Use the trader-state store plus market-stats stream. SDK 0.13.0’s documented `MarginMarketParamsStore({client: client.api})` shortcut failed on mainnet. Sections 5 and 8 give a browser-tested calculator using the current REST shapes. Long/short notionals in different markets both consume initial margin.
- **Equities:** Read `commodityMetadata.isAfterHours` and `executionPriceBand`. Phoenix can fill inside the band while the external market is closed. In the sampled first tiers, the documented bands imply ±5% for NVDA and ±10% for AMD.

**Evidence.** Mainnet probes on 2026-12-04 around 21:23–21:38 UTC (Dec 5 IST). Relative HTTP paths below use `https://perp-api.phoenix.trade`. Live HTTP requests used no bearer token. The browser probe ran from a loopback HTTP origin. All on-chain execution results are unsigned simulations with `sigVerify:false` at `https://api.mainnet-beta.solana.com`. The code examples assume a mainnet client and validated wallet addresses. Numeric samples are historical observations. [SDK source at the inspected revision](https://github.com/Ellipsis-Labs/rise-public/tree/eee611d22791bf56f88d9ec23f83815f387658fe/ts)

## 1. Per-market history and ratio charts

**Verified query:** `GET /v1/candles_v2/NVDA?timeframe=1h&from=1788566400000&to=1796342400000&limit=10000&includePartial=false`. Bounds are UTC epoch **milliseconds**, inclusive lower and exclusive upper. Use the same bounds for every leg. Documented timeframes are `1s, 5s, 1m, 5m, 15m, 30m, 1h, 4h, 1d`. Maximum page size is 10,000 bars. Follow `page.nextCursor` with `?cursor=...` alone (optional `enableCache` is permitted). Even an empty early page can have `hasMore:true`. [Candles v2](https://docs.phoenix.trade/api/exchange/get-candles-v2.md)

| Symbol | Final daily / hourly bars in 90 days | Earliest daily bar returned since 2016 | First daily bar in that query with trades and no external source |
|---|---:|---|---|
| NVDA | 90 / 2,160 | 2025-11-12, Hyperliquid | 2026-06-10 |
| AMD | 90 / 2,160 | 2025-12-04, Hyperliquid | 2026-06-23 |
| SOL | 90 / 2,160 | 2022-05-12, Binance | 2025-11-18 |
| ETH | 90 / 2,160 | 2024-05-08, Binance | 2025-11-18 |

The long-range query used `from=1451606400000&to=1796342400000&timeframe=1d&limit=10000`; all four reported `hasMore:false`. These are observed availability limits. A fixed retention guarantee or identical earliest date at every resolution is **UNVERIFIED**. Backfilled bars can include `externalSource` and zero Phoenix trades. All eight 90-day responses had a mark close on every bar and none had an external-source tag. Each returned HTTP 200 and `access-control-allow-origin: *` with `Origin: http://localhost:3000`. A separate browser fetch of all four hourly series succeeded concurrently.

Trimmed first daily NVDA bar:

```json
{"symbol":"NVDA","timeframe":"1d","from":1788566400000,"to":1796342400000,
 "bars":[{"time":1788566400000,"open":229.82,"high":231.38,"low":229.77,"close":231.02,
          "markOpen":229.71,"markHigh":231.25,"markLow":229.6,"markClose":231.03,
          "volume":18.894,"volumeQuote":4358.94388,"tradeCount":1417,"isFinal":true}],
 "page":{"hasMore":false}}
```

```ts
const API = "https://perp-api.phoenix.trade";
async function closes(symbol: string, from: number, to: number, timeframe: "1h" | "1d") {
  const query = new URLSearchParams({from: String(from), to: String(to), timeframe,
    limit: "10000", includePartial: "false"});
  const out = new Map<number, number>();
  let params = query;
  for (;;) {
    const res = await fetch(`${API}/v1/candles_v2/${encodeURIComponent(symbol)}?${params}`);
    if (!res.ok) throw Error(`Candles ${symbol}: HTTP ${res.status}`);
    const {bars, page} = await res.json();
    for (const b of bars) if (b.isFinal && b.markClose > 0) out.set(b.time, b.markClose);
    if (!page.hasMore) return out;
    if (!page.nextCursor) throw Error("Missing candle cursor");
    params = new URLSearchParams({cursor: page.nextCursor});
  }
}
const [a,b] = await Promise.all(["NVDA","AMD"].map(s => closes(s, from, to, "1h")));
const ratio = [...a].flatMap(([time,price]) => b.has(time) ? [{time, value:price/b.get(time)!}] : []);
```

For baskets, align all series and use the intended base quantities when valuing each side. Preserve gaps when any input is missing. Cache time windows and respect `Retry-After` on 429 (observed `2` seconds during burst tests). Legacy `GET /v1/candles/SOL?timeframe=1d&limit=1` returned a bare OHLC array with `markClose:68.75`. It takes `startTime/endTime` in ms, optional `enableExternalSource`, default limit 2,500. `/v1/prices/SOL/history` returned HTTP 401 `{"error":"missing_bearer_token"}`; its documented `start_time/end_time` are ISO date-times, with optional timeframe and limit (default 1,000, max 10,000). Documented result is `{market_id,symbol,prices:[{timestamp,mark_price,...}]}`; authenticated output **UNVERIFIED**. [Legacy candles](https://docs.phoenix.trade/api/exchange/get-candles.md) · [Price history](https://docs.phoenix.trade/api/exchange/get-price-history.md)

## 2. Hourly funding and pair carry

**Estimated current rate:** `GET /v1/market/SOL/stats/latest` returned `{"symbol":"SOL","timestamp_ms":"1796419434000","mark_price":61.45,"oracle_price":61.42,"current_funding_rate":0.00123709429527,"eight_hour_funding_rate":0.00989675436217,"annualized_funding_rate":10.8369460266}`. These are **percentage points** over the named periods. The eight-hour number is 8× hourly and the annualized number is 8,760× hourly. One request for the watchlist can use `GET /v1/markets/stats/latest` → `{markets:[...]}`. The estimate can change before hourly settlement. Phoenix documents the settlement basis as position size × index price × hourly fraction. [Latest stats](https://docs.phoenix.trade/api/exchange/get-latest-market-stats-by-symbol.md) · [Funding specification](https://docs.phoenix.trade/phoenix/margin-and-risk/funding-rate.md)

**Settled history:** `GET /v1/funding/overview/SOL` returned `{marketId:1,symbol:"SOL",points:[...]}` with 168 hourly rows. `GET /v1/funding/SOL/rates?limit=8` returned `{marketId:1,symbol:"SOL",rates:[{timestamp:1796418001,fundingRatePercentage:"0.001283"},...]}` (example row from the end). Query bounds `startTime/endTime` are milliseconds, row timestamps are **seconds**. Both document a default seven-day range and maximum one-year range. Overview uses `perMarketLimit` (500 default, 5,000 max). Rates uses `limit` (1,000 default, 10,000 max). [Funding overview](https://docs.phoenix.trade/api/exchange/get-market-funding-overview.md) · [Funding rates](https://docs.phoenix.trade/api/exchange/get-funding-rate-history.md)

At the same settlement, `timestamp=1796418001`:

| Symbol | fundingAmountPerUnit (USD/base) | markPrice | overview fundingRate | rates fundingRatePercentage | Amount ÷ mark, as % |
|---|---:|---:|---:|---:|---:|
| SOL | 0.000800 | 62.33 | 0.128349109578 | 0.001283 | 0.00128349 |
| ETH | 0.020000 | 1538.10 | 0.130030557181 | 0.001300 | 0.00130031 |
| NVDA | 0.001000 | 138.85 | 0.000720201656 | 0.000720 | 0.00072020 |
| AMD | 0.003000 | 450.78 | 0.000665513111 | 0.000666 | 0.00066551 |

Across every nonzero point in the 168-row samples, `fundingRate / (amount / mark)` rounded to **10,000 on SOL/ETH and 100 on AMD/NVDA**. Deriving the rate avoids a symbol-specific conversion rule. A positive amount is paid by longs. A trader history row independently showed a short receiving positive funding: `{"symbol":"BNB","fundingPayment":"0.002414","fundingRatePercentage":"0.000963","positionSize":"-0.34","positionSide":"Short"}`.

```ts
// signedUnits > 0 for a long. Positive output means the user receives USD.
const estimatedDaily = (signedUnits: number, stats: {oracle_price:number; current_funding_rate:number}) =>
  -signedUnits * stats.oracle_price * (stats.current_funding_rate / 100) * 24;
const settledHourly = (unitsAtSettlement: number, point: {fundingAmountPerUnit:string}) =>
  -unitsAtSettlement * Number(point.fundingAmountPerUnit);
const estimatedPairCarryUsdPerDay = legs.reduce((sum,l) => sum + estimatedDaily(l.units,l.stats), 0);
```

Label the first result “estimated / day, at current rates.” For trailing 24h carry on a fixed basket, sum 24 distinct settled hours. For actual account cash flows when size changes, use `GET /v1/trader/{authority}/funding-history` → `{events,prevCursor,nextCursor,hasMore}` and filter by symbol, subaccount and holding interval. A shared cross position cannot attribute funding to overlapping pairs without a fill ledger.

## 3. Flight builder fees and atomic execution

**Registration steps.** Choose a builder wallet with SOL. The dashboard links it to a Phoenix trader account which receives USDC collateral. If it needs a new default cross trader, use the no-referral onboarding flow: build via `POST /v1/exchange/build-register-ixs` with `{traderAuthority,txFeePayer,maxPositions}`, assemble the returned instructions, have the non-Phoenix payer sign, then use the documented `/v1/exchange/send-register-ixs` service for Phoenix's onboarding signature and submission. Only the build route was called in research. The file named `10-builder-onboarding-tx.ts` implements this **trader activation** step. Register the Flight builder separately via the Flight dashboard or `flight.buildRegisterBuilderIx`, signed by the builder wallet. Choose integer bps at registration. The registered authority can later sign `flight.buildUpdateFeeIx({traderAuthority,feeBps})`. [Flight dashboard](https://flight.phoenix.trade) · [Builder documentation](https://docs.phoenix.trade/builder-codes.md) · [Trader onboarding example](https://github.com/Ellipsis-Labs/rise-public/blob/eee611d22791bf56f88d9ec23f83815f387658fe/ts/examples/10-builder-onboarding-tx.ts)

**Measured SOL outlay**, no priority fee, two independent steps. The unsigned fresh-trader build returned two instructions with `includeRegisterTrader:true`, both simulated successfully. The builder registration probe used an existing eligible trader and simulated a 2 bps registration. Rent deposits are given separately from network fees.

| Step | New account allocation | Network fee | Total SOL for step |
|---|---:|---:|---:|
| Fresh default trader, 32 positions | 1,520 B / 0.008371840 SOL | 0.000010000 | 0.008381840 |
| Fresh default trader, 128 positions | 5,360 B / 0.027879040 SOL | 0.000010000 | 0.027889040 |
| Register existing eligible trader as builder | 216 B / 0.001747520 SOL | 0.000005000 | 0.001752520 |

Budget **0.010134360 SOL** for the 32-position route or **0.029641560 SOL** for the 128-position route at the measured fees. Wallet priority fees or a dashboard using a different instruction sequence can change totals. The live Flight global state decoded to `{maxFeeCapBps:10n}`; an 11 bps registration simulation failed. An existing active builder decoded to `{isActive:true,feeBps:7n}`. Derive the current PDAs with `flight.getFlightGlobalStateAddress()` and `flight.getFlightBuilderStateAddress(builderAuthority)`. Read their RPC account data with `flight.decodeGlobalState` and `flight.decodeBuilderState`. The routed builder’s `traderKey` is the collateral destination. The standard non-FX exchange taker fee is 3.5 bps before trader overrides. Add the builder fee to each filled leg’s absolute notional on both open and close. Market fills pay the builder’s trader account directly in the fill transaction. [Exchange fees](https://docs.phoenix.trade/phoenix/matching-engine/fees.md) · [Flight instruction builders](https://github.com/Ellipsis-Labs/rise-public/tree/eee611d22791bf56f88d9ec23f83815f387658fe/ts/src/flight/core/ixBuilders)

```ts
import {createPhoenixClient, flight, Side, OrderFlags, symbol, type Authority} from "@ellipsis-labs/rise";

// Separate, one-time instruction for the builder wallet after trader activation.
const registerIx = await flight.buildRegisterBuilderIx({
  traderAuthority: builderAuthority as Authority, traderPdaIndex:0, traderSubaccountIndex:0, feeBps:2n
});
const routed = createPhoenixClient({apiUrl:API, rpcUrl,
  exchangeMetadata:{stream:false}, flight:{builderAuthority:builderAuthority as Authority}});
await routed.exchange.ready();
const wrapped = await Promise.all(legs.map(async l => {
  const orderPacket = await routed.orderPackets.buildMarketOrderPacket({
    symbol:l.symbol, side:l.buy ? Side.Bid : Side.Ask, baseUnits:l.units,
    minBaseUnitsToFill:l.units, priceLimitUsd:l.limitUsd,
    orderFlags:l.close ? OrderFlags.ReduceOnly : OrderFlags.None,
  });
  return routed.ixs.buildPlaceMarketOrder({authority:owner as Authority,
    symbol:symbol(l.symbol), traderPdaIndex:0, traderSubaccountIndex:0, orderPacket});
}));
// Compile [...budgetIxs, ...wrapped.map(toWeb3)] into ONE v0 message as in spike/pair-live.ts.
// The user's wallet is the order signer. registerIx belongs to the builder setup transaction.
```

**Fee collection verified.** With the registered 7 bps default, Flight logged `Found trade amount 7405391, collected fee: 5183` on SOL and `7556854, collected fee: 5289` on ETH (native quote units, 1 USDC = 1,000,000). Configuring `flight:{builderAuthority,feeBpsOverride:2n}` also simulated successfully. The SOL fee on the same 7,405,391 quote lots dropped to 1,481. In a separate simulation the decoded recipient trader account’s `state.quoteLotCollateral` rose by 10,463 quote lots for the pair at 7 bps, and by 2,988 at 2 bps. The 11 bps override failed against the live 10 bps cap. Fill prices can move between simulations.

**Approval and size:** The owner-signed path takes the user's signature on the routed order transaction. No per-builder opt-in instruction, token allowance or builder signature was required in the simulations. All wrappers targeted `F1ightu9cujFYo34k9CabifLrJT8qzfDVM2Q7BqhJn2W` with 16 account metas each. The SDK chose the underlying Phoenix instructions. The simulation used the supplied trader, an existing active 7 bps builder, one CU-limit instruction, no lookup table, and one required signature.

| Ordered legs (cumulative) | v0 wire bytes | CU consumed | simulateTransaction.value.err |
|---|---:|---:|---|
| Long 0.12 SOL, short 0.005 ETH | 872 | 361,859 | null |
| Add long 0.05 NVDA | 1,028 | 655,640 | null |
| Add short 0.015 AMD | 1,184 | 862,363 | null |

A second four-instruction simulation opened SOL/ETH and closed both positions with opposite-side, full-minimum-fill, reduce-only Flight orders in the same message: 1,056 bytes, 832,742 CU, `err:null`. A separate SOL/ETH probe set the short ETH minimum price to $9,999. SOL reached collateral transfer, then the second wrapper returned `{"InstructionError":[2,{"Custom":24578}]}` (0x6002). Atomic rollback covers the first fill and its fee. Serialize the **actual** message including priority-fee instructions before requesting the wallet signature, and simulate it with the selected legs and account state. Signer path, account list and fill complexity can change bytes/CU. [Flight market-order example](https://github.com/Ellipsis-Labs/rise-public/blob/eee611d22791bf56f88d9ec23f83815f387658fe/ts/examples/06-flight-market-order.ts)

## 4. Browser and Next.js App Router

**Verified bundle and runtime:** `@ellipsis-labs/rise@0.13.0` is ESM. Its package root exports `types:./dist/index.d.ts`, `react-native:./dist/native/index.js`, and `default:./dist/index.js`. A normal web client resolves the default branch. Bun is listed in package engines. The web bundle ran in Chromium with standard browser APIs. The socket uses global `WebSocket`, HTTP uses `fetch`, and the exchange stream imports `decompress` from `fzstd` (JS). The CLI examples' fs/keypair code belongs outside the frontend. [Package manifest](https://github.com/Ellipsis-Labs/rise-public/blob/eee611d22791bf56f88d9ec23f83815f387658fe/ts/package.json)

```ts
"use client";
import {useEffect} from "react";
import {createPhoenixClient} from "@ellipsis-labs/rise";

export function MarketFeed({onReady}: {onReady:(c:ReturnType<typeof createPhoenixClient>)=>void}) {
  useEffect(() => {
    const c = createPhoenixClient({apiUrl:"https://perp-api.phoenix.trade",
      rpcUrl:"https://api.mainnet-beta.solana.com", ws:{connectMode:"eager"}});
    onReady(c);
    return () => c.dispose();
  }, [onReady]); // supply a stable callback, one provider/client per session
  return null;
}
```

Test command in a temporary directory: `esbuild entry.ts --bundle --platform=browser --target=es2022 --format=esm --minify --outfile=browser.mjs` (esbuild 0.28.2). A tiny entry re-exporting the client, trader store, margin params store, Flight and Side produced **1,073,581 bytes**, 255,363 bytes gzipped. A second entry bundling Rise, web3.js transaction classes and an explicit `import {Buffer} from "buffer"` also compiled (1.3 MB minified). No Node-core aliases or global shim flags were used. Import `Buffer` explicitly for the spike's kit-to-web3 conversion and declare `buffer` as an app dependency if using it. Test in a secure context (localhost or HTTPS). Browser reads returned `["NVDA",200,2160]` etc., and live subscriptions worked in the same client. A separate clean production App Router probe used Next 16.5.0 (Turbopack), React 19.3.1, Rise 0.13.0, web3.js 1.99.0 and buffer 6.0.3. `next build` completed with a statically prerendered root. After `next start`, its client component rendered `Subaccounts 2, buffer bytes 4` from a real snapshot and an explicit Buffer import. It required no custom Next config. The app’s own production build, webpack mode and a real Phantom/Solflare signing prompt are **UNVERIFIED** here.

## 5. Live state, PnL, risk and liquidation estimates

**Endpoints:** `GET /v1/trader/state/{authority}?traderPdaIndex=0` for a slot-stamped bootstrap and HTTP margin summary. `wss://perp-api.phoenix.trade/v1/ws` for trader-state snapshots/deltas and market stats. `client.streams.marketStats(symbol,signal)` normalizes the `marketStatsV2` channel. The browser trader resource reached `health:"live",lastMessageType:"snapshot"` and returned two subaccounts. A concurrent SOL update included `{symbol:"SOL",stats:{markPrice:61.35,oraclePrice:61.31,currentFundingRate:0.001232998279453047,cumulativeFundingQuoteLotsPerBaseLot:"51678"}}`. Transport health and financial risk tier are separate values. [Trader store example](https://github.com/Ellipsis-Labs/rise-public/blob/eee611d22791bf56f88d9ec23f83815f387658fe/ts/examples/04-trader-state-store.ts) · [WebSocket API](https://docs.phoenix.trade/api/websocket.md)

Trimmed HTTP snapshot from the supplied wallet:

```json
{"traderPdaIndex":0,"slot":477523932,"slotIndex":630,"snapshot":{"subaccounts":[
 {"subaccountIndex":0,"collateral":"52481708","positions":[],"margin":{
  "effectiveCollateral":{"value":52481708,"decimals":6,"ui":"52.481708"},
  "initialMargin":{"value":0,"decimals":6,"ui":"0.000000"},
  "riskState":"healthy","riskTier":"safe","positions":{}}}]}}
```

```ts
import {createTraderStateStore} from "@ellipsis-labs/rise";
const store = createTraderStateStore(client);
const resource = store.resource({authority:owner, traderPdaIndex:0});
const release = resource.retain();
const ctrl = new AbortController();
const unsubscribe = resource.subscribe((state, previous) => {
  if (state.snapshot !== previous.snapshot) renderTrader(resource.marginInputs());
});
await resource.ready();
const prices = (async () => {
  for await (const {symbol,stats} of client.streams!.marketStats(undefined,ctrl.signal)) {
    updatePrices(symbol, stats.markPrice, stats.oraclePrice); // cache, then recompute
  }
})();
void prices.catch(e => { if (!ctrl.signal.aborted) showFeedError(e); });
// Component cleanup: ctrl.abort(); unsubscribe(); release(); store.close();
// Dispose the shared Phoenix client when its owning provider unmounts.
```

Use signed `basePositionLots / 10**baseLotsDecimals` and `entryPriceUsd` for per-leg mark PnL: `units * (mark - entry)`. The SDK can convert `entryPriceTicks` with `ticksToUsdWithMarketParams` if the optional USD field is absent. Position rows carry `accumulatedFundingQuoteLots` and `unsettledFundingQuoteLots` in 1e-6 USD. Treat the former as accumulated funding for the position, the latter as pending. Use the account’s actual funding-history events for lifetime realized payments. The HTTP `sub.margin` also exposes `unrealizedPnl.ui`, `accumulatedFunding.ui`, `unsettledFundingOwed.ui`, `maintenanceMargin.ui` and a `positions` map containing `liquidationPrice.ui` per entry. The supplied account was flat. On a public non-flat snapshot, `positions[]` had `{symbol:"AAPL",basePositionLots:"-200000",entryPriceUsd:"337.44",accumulatedFundingQuoteLots:"476200000"}` and `sub.margin.positions.AAPL.liquidationPrice` was `{value:1644630,decimals:3,ui:"1644.630"}`. Use each amount’s own decimals. Streaming trader-state updates need fresh prices and locally computed margin.

**Working 0.13.0 risk adapter.** In Chromium the published margin quick-start failed with `TypeError: Cannot read properties of undefined (reading 'map')`. The store expects `getMarkets()` to return an object with `.markets`, whereas this version's live client returns an array. Its default price source also expects a nested `.market`. The following adapter passed a strict TypeScript check and ran in the browser against mainnet. Pass all held, ordered, proposed and collateral-pricing symbols in `required`. Cache configuration and reapply the mapping to fresh market stats, funding state and spot collateral oracles as they change. Fetching the three bootstrap endpoints on every price tick would hit rate limits. [SDK margin implementation](https://github.com/Ellipsis-Labs/rise-public/tree/eee611d22791bf56f88d9ec23f83815f387658fe/ts/src/margin)

```ts
import {createMarginCalculator, priceUsdToTicksWithMarketParams, spotCollateralParamsFromAssets, type PhoenixClient, type MarketParams} from '@ellipsis-labs/rise';
export async function loadRisk(client: PhoenixClient, required: Set<string>) {
  const [configs, {markets: prices}, assets] = await Promise.all([
    client.api.markets().getMarkets(), client.api.markets().getLatestMarketsStats(),
    client.api.collateral().getAssets()
  ]);
  const bySymbol = new Map(prices.map(p => [p.symbol,p]));
  const idToSymbol = new Map(configs.map(m => [m.assetId,m.symbol]));
  const spot = spotCollateralParamsFromAssets(assets,idToSymbol);
  const markets: MarketParams[] = [];
  for (const m of configs) {
    const p = bySymbol.get(m.symbol);
    if (!p || !(p.mark_price > 0 && p.oracle_price > 0)) continue;
    const ticks = (usd:number) => String(priceUsdToTicksWithMarketParams(usd,m));
    const r = m.riskFactors;
    const bps = (b:number|undefined, pct:number) => String(b ?? Math.round(pct*100));
    markets.push({symbol:m.symbol,assetId:m.assetId,tickSize:String(m.tickSize),
      baseLotDecimals:m.baseLotsDecimals,markPriceTicks:ticks(p.mark_price),
      indexPriceTicks:ticks(p.oracle_price),isolatedOnly:m.isolatedOnly,
      leverageTiers:m.leverageTiers.map(t=>({upperBoundSize:String(t.maxSizeBaseLots),
        maxLeverage:String(t.maxLeverage),limitOrderRiskFactorBps:bps(t.limitOrderRiskFactorBps,t.limitOrderRiskFactor)})),
      riskFactors:{maintenanceMarginFactorBps:bps(r.maintenanceBps,r.maintenance),
        backstopMarginFactorBps:bps(r.backstopBps,r.backstop),highRiskMarginFactorBps:bps(r.highRiskBps,r.highRisk)},
      cancelOrderRiskFactorBps:bps(r.cancelOrderBps,r.cancelOrder),upnlRiskFactor:bps(r.upnlBps,r.upnl),
      upnlRiskFactorForWithdrawals:bps(r.upnlForWithdrawalsBps,r.upnlForWithdrawals)});
  }
  for (const s of required) if (!markets.some(m=>m.symbol===s)) throw Error('Missing risk inputs for '+s);
  return {calc:createMarginCalculator(markets,spot),marks:new Map(markets.map(m=>[m.symbol,m.markPriceTicks]))};
}
```

```ts
const inputs = resource.marginInputs();
if (!inputs) throw Error("Trader state is loading");
const {calc} = await loadRisk(client, required);
const cross = inputs.subaccounts.find(s => s.subaccountIndex === 0)!;
const {margin} = calc.computeSubaccountMarginFromInputs(cross);
const {positions} = calc.computeSubaccountLiquidationPricesFromInputs(cross);
// margin.{riskTier,riskState,unrealizedPnlQuoteLots,accumulatedFundingQuoteLots,...}
// positions[].{symbol,liquidationPriceUsd,liquidationPriceTicks}; null is possible.
```

There is one risk state per cross account. Each position’s estimated liquidation price answers what happens if **that market’s mark alone moves** while the rest of the account stays fixed. Report a null estimate as “no positive threshold in this scenario.” An account-wide single liquidation price across several independently moving assets has no unique value. For an on-chain comparison, the SDK exposes read-only `client.rpc.hawkeye.viewLiquidationPrice({authority,traderPdaIndex:0,traderSubaccountIndex:0,symbol:symbol("SOL")})`; check `err`, require `returnData.decoded.status.label === "found"`, and convert `liquidationPriceTicks` with `ticksToUsdWithMarketParams`. A live unsigned AAPL probe on an open short returned `{err:null}` and decoded `{assetId:40,status:{code:1,label:"found"},side:{code:2,label:"short"},markPriceTicks:34556n,liquidationPriceTicks:1004953n}`. At $0.01 per tick the estimated boundary was $10,049.53. HTTP and simulation samples can reflect different slots. [Margin and Hawkeye](https://docs.phoenix.trade/sdk/margin.md)

## 6. Grouping, recovery and portfolios

**Use opening signature + signed filled lots in local storage.** Persist a pending intent when submitting, promote it on confirmation, then reconcile from trade history on reconnect, including after a wallet confirms but the tab disappears. Key by network, program, authority, portfolio and subaccount. Record each fill ID once, actual filled units/lots and close signatures. Enforce distinct symbols within the basket, reserve them across local pairs, and compare expected totals against live positions before closing. On mismatch, show the conflict and require position review. The spike’s “close all positions” command closes unrelated exposure in a shared cross account. For pair close, build reduce-only IOCs capped by **that pair’s remaining lots and the actual same-direction position**, full minimum fill on every leg.

**Live endpoint results** for authority `3rfdTMbT31U3b9bq1zwJZ4Jbg7feEJHRC7UtHnEAypX5`; its (0,0) trader PDA is `94T9WSLzS413EAFcW5VHA6s9y6D2s3ifMW3PxpXBESNX`.

| GET endpoint | Result |
|---|---|
| `/v1/trader/{authority}/order-history?limit=50` | `{"data":[],"hasMore":false}` despite known market fills |
| `/v1/traders/{authority}/orders_v2?limit=50` | `{"error":"Trader not found"}` |
| `/v1/traders/{traderPda}/orders_v2?limit=50` | 18 rows, including the SOL/ETH open and close |
| `/v1/users/{authority}/orders_v2?trader_pda_index=0&limit=50` | Same 18 rows. `limit` required on the order queries |
| `/v1/users/{authority}/trades_v2?trader_pda_index=0&limit=50` | 18 rows with `signature,fillId,slot,slotIndex,instructionIndex,marketSymbol,baseLotsDelta,price,fees`. No client order ID in these fills |
| `/v1/trader/{authority}/trades-history` | Same recent pair fills and transaction signatures. Both history variants included older isolated-account rows; filter subaccount explicitly |

A SOL order-history row had `{"instructionType":"PlaceMarketOrder","marketSymbol":"SOL","intended":{"side":"sell","baseLots":19,"baseQty":"0.19","clientOrderId":null,"isReduceOnly":true},"fillBeforePlacement":{"totalBaseQtyFilled":"0.19"},"status":"filled"}`. All 18 rows had a null tag. OpenAPI defines `intended.clientOrderId` as a nullable string. The SDK market packet accepts a bigint tag and defaults to `0n`. A separate public **filled SOL market order** at slot 477526471 had `intended.clientOrderId:"792e1beabba115051ee713aa1d6117c8"`. The same 16 bytes appear in its top-level Phoenix order instruction. Order-history thus preserves a nonzero tag for direct market orders. Treat the returned string as wire-order hex (preserve leading zeros); the packet codec encodes a u128. A nonzero Flight-wrapped tag round-trip remains **UNVERIFIED**. Use signatures as the primary recovery key. [Matched on-chain instruction](https://solscan.io/tx/3heuW7qVmoUthr3qoEqsrZ5ivF2zi8fjvuKmRjC69H3hjvXG6XBd9vQEFTaxDvZB32r7ASbVaRaZK584SEvFZ58e) [Order history v2](https://docs.phoenix.trade/api/trader/get-order-history-v2.md)

For the two recent atomic transactions, trade history reported:

| Transaction | Slot | SOL delta | ETH delta |
|---|---:|---:|---:|
| [Open](https://solscan.io/tx/j65wtbRkhL481Rh9ByvVeuQ82k28bhGMsJx2iKwJtkjBZpcTLEPE6fAoYCoTzydq4CeNNmuBtPmgESTDn5zB48c) | 477519847 | +0.19 | −0.007 |
| [Close](https://solscan.io/tx/4LENG1vurYdnDxaBLGWPe6F36N8sVfHxyt2sgmK5yHnnY29yx2nfuBo8p8vfUaViD5gFBrqcTo1BrRFet73PJB6r) | 477520135 | −0.19 | +0.007 |

Despite the name, trade-history `baseLotsDelta` here contains **decimal base units**. Order-history `intended.baseLots` and state `basePositionLots` contain integer lots. Group by signature across market fills, then sum per symbol after deduplicating `fillId`. Signature grouping recovers which legs executed together. After storage loss, an atomic multi-market transaction alone does not identify its originating app, strategy name, preferred weights or intended close linkage.

```ts
const key = `pear:mainnet:${programId}:${owner}:0:0:${openSignature}`;
localStorage.setItem(key, JSON.stringify({version:1, openSignature, closeSignatures:[],
  legs:filledLegs.map(l => ({symbol:l.symbol, signedLots:String(l.signedLots)}))}));
const res = await fetch(`${API}/v1/users/${owner}/trades_v2?trader_pda_index=0&limit=50`);
if (!res.ok) throw Error(`Trade history ${res.status}`);
const page = await res.json(); // follow history cursors if the signature is older
const fills = page.data.filter((f: {signature:string;subaccountIndex:number}) =>
  f.signature === openSignature && f.subaccountIndex === 0);
```

**One cross portfolio per pair is currently unavailable.** Live `GET /v1/view/exchange/status` gave `{"active":true,"runningState":"active","gated":true,"withdrawalsAvailable":true}`. With gating enabled only PDA index 0 can be activated. There is no client-signable registration-and-funding sequence that activates a second tradable cross portfolio under these documented rules, hence no usable per-pair portfolio cost. A different **subaccount** index is available, but isolated children support one position each and partition collateral. Simulated child setup on this wallet succeeded: `buildRegisterTrader({authority,marginType:MarginType.Isolated,traderPdaIndex:0,traderSubaccountIndex:8})`, then `buildSyncParentToChild({traderWallet:authority,traderPdaIndex:0,traderSubaccountIndex:8})`, then `buildTransferCollateral({authority,traderPdaIndex:0,srcSubaccountIndex:0,dstSubaccountIndex:8,amount:1000000n})`. Owner was the only signer. New child allocation was 280 B / 0.002072640 SOL, plus 0.000005 SOL network fee, with 1 USDC moved internally. This gives one isolated **leg**. [Account indexes, capabilities and collateral transfers](https://docs.phoenix.trade/sdk/accounts.md)

## 7. Equity hours and closed-period execution bounds

Read `GET /v1/view/exchange/market/{symbol}` (or `client.exchange.market(symbol)` after ready) for the matching-engine metadata, then `GET /v1/market/{symbol}/next-market-calendar-transition` for the calendar countdown. Both NVDA and AMD were still in external pricing at the sample time, after 4 p.m. New York. A hard-coded regular-session test would have shown the wrong warning.

```json
{"market":"NVDA","marketCalendarId":"us_equities_extended","currentState":"open",
 "utcNextTransition":"2026-12-05T01:00:00Z","nextMarketState":"afterHours"}
```

Market sample: `{"symbol":"NVDA","marketStatus":"active","commodityMetadata":{"isCommodity":true,"isReopen":false,"isAfterHours":false,"status":"active","afterHoursRadius":{"value":0,"decimals":3,"ui":"0.000"}}}`. Equity perps use this “commodity” metadata structure. SOL and ETH returned `{"error":"market_calendar_not_configured",...}` for the countdown. The equity calendar route `/v1/market/NVDA/market-calendar` returned a `rawJson` **string** with weekly session windows (including overnight and internal), calendar URI, hash and load time. Prefer the server transition and current exchange state for open/closed rendering.

```ts
const m = await client.api.markets().getMarket("NVDA");
const c = m.commodityMetadata;
if (c?.isAfterHours) {
  const last = Number(c.lastKnownIndexPrice?.ui);
  const radius = Number(c.afterHoursRadius.ui); // absolute USD price distance
  const band = c.executionPriceBand;
  const pct = last > 0 && radius > 0 ? 100 * radius / last : null;
  showClosedPeriod({percent:pct, minUsd:band?.min.ui, maxUsd:band?.max.ui});
}
```

The SDK constructs `executionPriceBand.{min,max}` around the **last known external index**, each bound a `{value,decimals,ui}` amount. It also exposes `markPriceBand`, `isReopen` and `lastIndexExpiryTimestamp`. Use execution bounds for fills. Show “External market closed · Phoenix fills limited to $min–$max (±X%)” when values exist; otherwise show the session warning without inventing endpoints. Docs specify radius = last external price / maximum leverage. First-tier metadata at test time gave NVDA, AAPL and QQQ 20× (5%) and AMD 10× (10%). Actual closed-equity JSON with populated bounds was **UNVERIFIED** during this open session. Refresh on the transition, and handle a paused or restricted Phoenix market separately. [Mark price and bounds](https://docs.phoenix.trade/phoenix/real-world-assets/mark-price-and-bounds.md) · [SDK band construction](https://github.com/Ellipsis-Labs/rise-public/blob/eee611d22791bf56f88d9ec23f83815f387658fe/ts/src/exchange-cache/_metadataShared.ts)

## 8. Cross-margin requirements and max size

For a new position in a first-tier market, the initial position margin is approximately `abs(base units) × mark / max leverage`. Add it **across markets**. A SOL long and an ETH short share effective collateral but receive no cross-symbol directional offset. Inside one symbol, the resulting signed position can shrink or flip. The SDK uses resulting size, per-market leverage interpolation between tier bounds, quote-lot rounding, and risk-increasing resting order exposure. For each market the limit-order component uses the larger of the bid-side and ask-side incremental requirements. Cross free margin for opening risk is `effectiveCollateral − initialMargin`. Withdrawable collateral uses a separate calculation. [Margin math](https://docs.phoenix.trade/phoenix/margin-and-risk/margin-math.md) · [SDK leverage interpolation](https://github.com/Ellipsis-Labs/rise-public/blob/eee611d22791bf56f88d9ec23f83815f387658fe/ts/src/margin/math.ts)

**Browser calculator result on the supplied account.** Starting effective collateral was $52.481708, initial margin $0. Projected a 0.12 SOL bid at $61.35 and a 0.005 ETH ask at $1,515.20, both at the mark, no fees in this arithmetic check. Their first-tier leverage was 25× each. Initial margins were $0.294480 and $0.303040, total **$0.597520**, also equal to the SDK result. Maintenance rose by $0.298760. Effective collateral stayed constant. The scenario returned `{"symbol":"ETH","liquidationPriceUsd":11747.2}` and `{"symbol":"SOL","liquidationPriceUsd":null}`.

```ts
import type {MarginSimulationAction} from "@ellipsis-labs/rise";
// calc and cross from §5; baseLots is positive integer lots, priceTicks is the fill estimate.
const actions: MarginSimulationAction[] = legs.map(l => ({
  type:"fillPosition", symbol:l.symbol, side:l.buy ? "bid" : "ask",
  baseLots:String(l.baseLots), priceTicks:String(l.fillTicks),
  feeQuoteLots:String(l.exchangeAndBuilderFeeQuoteLots),
}));
const preview = calc.simulateMargin({subaccount:cross, actions});
const requiredDelta = BigInt(preview.delta.initialMarginQuoteLots);
const freeAfter = BigInt(preview.after.margin.effectiveCollateralQuoteLots)
                - BigInt(preview.after.margin.initialMarginQuoteLots);
// Divide quote lots by 1e6 for display. Keep integer lots for decisions.
```

**Max basket size:** For a flat, non-overlapping basket entirely in first tiers with flat marks, gross notional ceiling before fees is `freeMargin / sum(abs(weight[i]) / leverage[i])` for absolute weights summing to 1. At 50/50 and 25× on both legs, $50 free permits at most $1,250 gross, $625 per leg before costs. For the UI, quantize each candidate basket to integer lots, estimate fills from depth, include taker and builder fees, and run the projected actions against the **whole** cross subaccount. Check each instruction prefix for available margin in execution order. Search for the largest feasible basket scale in the monotonic risk-increasing range. Existing positions that reduce or flip require re-evaluating the position transitions; the simple flat-book formula and a single-leg SDK max-size helper do not solve that case. Reserve room for fill slippage and refresh the live state before signing. Matching depth, risk flags, isolated-only markets and full-minimum-fill constraints can all bind earlier than collateral.
