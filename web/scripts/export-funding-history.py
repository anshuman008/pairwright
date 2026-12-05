"""Export daily average Phoenix funding (APR %) from a funding-arb SQLite DB.

    python3 scripts/export-funding-history.py <funding-arb.db> public/data/phoenix-funding-daily.json

APR % follows funding-arb's normalization: positive = longs pay shorts.
"""
import json
import sqlite3
import sys

db, out = sys.argv[1], sys.argv[2]
con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
rows = con.execute(
    """select symbol, date(ts, 'unixepoch') as d, avg(apr), count(*)
       from funding_points where venue = 'phoenix'
       group by symbol, d order by symbol, d"""
).fetchall()
series = {}
for symbol, day, apr, n in rows:
    series.setdefault(symbol, []).append([day, round(apr, 3), n])
first, last = con.execute("select date(min(ts),'unixepoch'), date(max(ts),'unixepoch') from funding_points where venue='phoenix'").fetchone()
json.dump(
    {
        "source": "Phoenix funding observations collected by funding-arb (polled ~every minute)",
        "units": "APR percent; positive = longs pay shorts",
        "range": [first, last],
        "series": series,
    },
    open(out, "w"),
    separators=(",", ":"),
)
print(f"{len(series)} symbols, {len(rows)} symbol-days, {first}..{last} -> {out}")
