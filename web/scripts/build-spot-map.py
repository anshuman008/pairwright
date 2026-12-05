"""Map Phoenix perp markets to verified Solana spot tokens (Jupiter) for carry.

    python3 scripts/build-spot-map.py src/lib/phoenix/spot-map.json

A market is kept only if a Jupiter-verified token with the matching symbol
(ticker + "x" with the xstocks tag for equities) prices within 3% of the
Phoenix mark, which filters out unrelated tokens that share a ticker.
"""
import json, sys, time, urllib.request

UA = {"User-Agent": "pairwright-spot-map"}
get = lambda url: json.load(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30))
markets = get("https://perp-api.phoenix.trade/v1/view/exchange")["markets"]
stats = {m["symbol"]: m for m in get("https://perp-api.phoenix.trade/v1/markets/stats/latest")["markets"]}
verified = get("https://lite-api.jup.ag/tokens/v2/tag?query=verified")
by_symbol = {}
for t in verified:
    by_symbol.setdefault(t["symbol"].upper(), []).append(t)

cands = {}
for m in markets:
    sym, cls = m["symbol"], (m.get("metadata") or {}).get("assetClass")
    if m["marketStatus"] != "active" or sym not in stats:
        continue
    kilo = sym.startswith("k") and sym[1:].isupper()
    base = sym[1:] if kilo else sym
    want = (base + "x" if cls == "equities" else base).upper()
    opts = [t for t in by_symbol.get(want, []) if cls != "equities" or "xstocks" in (t.get("tags") or [])]
    if opts:
        t = max(opts, key=lambda t: t.get("liquidity") or 0)
        cands[sym] = {"perp": sym, "assetClass": cls, "spotMint": t["id"], "spotSymbol": t["symbol"],
                      "spotDecimals": t["decimals"], "perpUnitsPerToken": 1 / 1000 if kilo else 1,
                      "listedLiquidityUsd": round(t.get("liquidity") or 0)}

ids = [c["spotMint"] for c in cands.values()]
prices = {}
for i in range(0, len(ids), 50):
    prices.update(get("https://lite-api.jup.ag/price/v3?ids=" + ",".join(ids[i:i + 50])))
    time.sleep(0.5)
out = []
for sym, c in cands.items():
    p = (prices.get(c["spotMint"]) or {}).get("usdPrice")
    if not p:
        continue
    ratio = p / c["perpUnitsPerToken"] / stats[sym]["mark_price"]
    if abs(ratio - 1) < 0.03:
        out.append({**c, "priceRatioAtBuild": round(ratio, 4)})
out.sort(key=lambda c: -c["listedLiquidityUsd"])
json.dump({"builtAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "markets": out}, open(sys.argv[1], "w"), indent=1)
print(f"{len(out)} price-verified of {len(cands)} symbol matches -> {sys.argv[1]}")
