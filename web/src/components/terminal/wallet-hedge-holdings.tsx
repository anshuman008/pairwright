"use client";

import Image from "next/image";
import { useState } from "react";
import type { HedgeHolding, WalletHedgeAnalysis } from "@/lib/hedge/types";
import { Icon } from "./icon";
import { Logo, usd } from "./shared";
import { percent } from "./wallet-hedge-chart";

const verdicts = {
  "hedges-well": ["Hedges well", "long"],
  partial: ["Partly", "wh-amber"],
  "wont-help": ["Won’t help", "short"],
};

function Token({ holding }: { holding: HedgeHolding }) {
  const { mint, symbol, imageUrl, directPerp } = holding;
  const [failed, setFailed] = useState(false);
  return (
    <div className="wh-token">
      {imageUrl?.startsWith("https://") && !failed ? (
        <Image unoptimized width={28} height={28} src={imageUrl} alt=""
          referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      ) : directPerp ? <Logo symbol={directPerp} /> : (
        <span className="coin" aria-hidden="true"><bdi>{symbol.slice(0, 2)}</bdi></span>
      )}
      <div>
        <a href={"https://solscan.io/token/" + mint} target="_blank" rel="noreferrer" title={mint}>
          <bdi>{symbol}</bdi>
        </a>
        {directPerp && <small className="wh-direct">Phoenix lists {directPerp} · Hedge it directly</small>}
      </div>
    </div>
  );
}

function RiskFlags({ holding: { risk } }: { holding: HedgeHolding }) {
  if (!risk) return <>—</>;
  return (
    <div className="wh-flags">
      {risk.honeypot === "yes" && <span className="short">Honeypot flagged</span>}
      {risk.mintAuthority && <span className="wh-amber">Mint active</span>}
      {risk.freezeAuthority && <span className="wh-amber">Freeze active</span>}
      {risk.top10Pct != null && <span>Top 10 {risk.top10Pct.toFixed(1)}%</span>}
      {risk.gtScore != null && <span title="CoinGecko token trust score">GT {Math.round(risk.gtScore)}</span>}
    </div>
  );
}

function HoldingRow({ holding: h }: { holding: HedgeHolding }) {
  const verdict = h.verdict && verdicts[h.verdict];
  return (
    <tr>
      <th scope="row"><Token holding={h} /></th>
      <td>{h.priceUsd == null ? "—" : usd(h.valueUsd, true)}</td>
      {h.status === "measured" ? (
        <>
          <td data-label="Weight">{percent(h.weight, 1)}</td>
          <td data-label="Beta">{h.beta?.toFixed(2) ?? "—"}</td>
          <td data-label="Held-out test">
            {verdict ? (
              <span className={"wh-chip " + verdict[1]} title={percent(h.heldOutReduction, 1) + " variance removed"}>
                {verdict[0]}
              </span>
            ) : "—"}
          </td>
          <td data-label="Risk share">
            <span className="wh-risk">
              <span aria-hidden="true"><i style={{ width: percent(Math.min(1, Math.max(0, h.residualShare ?? 0)), 2) }} /></span>
              {percent(h.residualShare, 1)}
            </span>
          </td>
        </>
      ) : (
        <td colSpan={4} className="wh-note">{h.note ?? (h.status === "stable" ? "Stablecoin · Outside the basket" : "Outside the basket")}</td>
      )}
      <td data-label="Sell cost">{percent(h.sell?.costPct, 2)}</td>
      <td data-label="Token risk"><RiskFlags holding={h} /></td>
    </tr>
  );
}

export function Holdings({ data }: { data: WalletHedgeAnalysis }) {
  const [expanded, setExpanded] = useState(false);
  const measured = data.holdings.filter((h) => h.status === "measured");
  const hidden = data.holdings.filter((h) => h.status === "small" || h.status === "unpriced");
  const other = data.holdings.filter((h) => h.status === "stable" || h.status === "illiquid" || h.status === "new");
  const top = measured.filter((h) => (h.residualShare ?? 0) > 0)
    .sort((a, b) => b.residualShare! - a.residualShare!).slice(0, 3);
  const share = top.reduce((sum, h) => sum + h.residualShare!, 0);
  return (
    <section className="panel wh-holdings">
      <div className="wh-panel">
        <div className="between">
          <h2 className="sectiontitle">Holdings</h2>
          <span className="k">{measured.length} measured · {other.length + hidden.length} outside basket</span>
        </div>
        {share > 0.001 && (
          <p className="wh-residual">
            <strong>{top.map((h, i) => (
              <span key={h.mint}>{i > 0 && (i === top.length - 1 ? " and " : ", ")}<bdi>{h.symbol}</bdi></span>
            ))}</strong>{" "}
            {top.length === 1 ? "accounts" : "account"} for <strong>{percent(share, 1)}</strong> of the risk the hedge can’t remove.
          </p>
        )}
      </div>
      <table aria-label="Wallet holdings by hedge coverage">
        <thead>
          <tr>
            <th>Token</th><th>Value</th><th>Weight</th><th>Beta</th>
            <th>Held-out test</th><th>Risk share</th><th>Sell cost</th><th>Token risk</th>
          </tr>
        </thead>
        <tbody>
          {[...measured, ...other, ...(expanded ? hidden : [])].map((h) => <HoldingRow key={h.mint} holding={h} />)}
        </tbody>
      </table>
      {!data.holdings.length && <p className="wh-panel muted">No holdings returned.</p>}
      {!!hidden.length && (
        <button className="secondary" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? "Show fewer" : "Show " + hidden.length + " more"} <Icon name="down" />
        </button>
      )}
      <p className="wh-table-key k">
        Weight is each token’s share of the measured basket. Risk share is its contribution to remaining variance.
        Top 10 shows holder concentration. GT is CoinGecko’s token trust score. Mint and freeze flags indicate active authorities.
      </p>
    </section>
  );
}
