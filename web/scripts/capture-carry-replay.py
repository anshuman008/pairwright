"""Capture 168 completed hours ending at a supplied UTC hour (epoch seconds)."""
import json
import sys
from pathlib import Path
from urllib.request import urlopen

end = int(sys.argv[1])
assert end % 3600 == 0
start = end - 168 * 3600
funding_url = f"https://perp-api.phoenix.trade/v1/funding/overview/SOL?startTime={start*1000}&endTime={(end+120)*1000}&perMarketLimit=175"
spot_url = f"https://api.kraken.com/0/public/OHLC?pair=JITOSOLUSD&interval=60&since={start-3600}"
def read(url):
    with urlopen(url, timeout=20) as response:
        return json.load(response)
spot = {r[0] + 3600: r for r in read(spot_url)["result"]["JITOSOLUSD"]}
points = read(funding_url)["points"]
rates = {int(p["timestamp"]) // 3600 * 3600: p for p in points}
rows = []
for hour in range(start, end + 1, 3600):
    p, bar = rates[hour], spot[hour]
    rows.append({"time": hour, "spot": float(bar[4]), "perp": float(p["markPrice"]),
                 "funding": float(p["fundingAmountPerUnit"]), "spotTrades": bar[7]})
out = Path(__file__).resolve().parents[1] / "src/data/jitosol-replay.json"
out.write_text(json.dumps({"spotSource": spot_url, "perpSource": funding_url, "hours": rows}, separators=(",", ":")) + "\n")
print(len(rows), "aligned hourly observations")
