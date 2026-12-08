"use client";
// Shown after a pair or carry opens: share the confirmed trade as a link or an X post.
import { useState } from "react";
import type { ResolvedLeg } from "@/lib/phoenix/pair";
import type { StatLeg } from "@/lib/phoenix/pair-stats";
import { carryShareUrl, postCarryOnXUrl, postOnXUrl, shareUrl, type CarryShare } from "@/lib/phoenix/share";
import { Icon } from "./icon";

export function ShareTrade({ legs, signature }: { legs: ResolvedLeg[]; signature?: string | null }) {
  const stat: StatLeg[] = legs.map((l) => ({ symbol: l.symbol, side: l.side, amount: l.notional.toFixed(2) }));
  return <ShareRow url={shareUrl(stat, signature)} xUrl={postOnXUrl(stat, signature)} />;
}

/** Shown after a carry or a held-spot hedge opens. */
export function ShareCarry({
  carry,
  label,
  perp,
  held,
  signature,
}: {
  carry: CarryShare;
  label: string;
  perp: string;
  held?: boolean;
  signature?: string | null;
}) {
  return (
    <ShareRow
      url={carryShareUrl(carry, signature)}
      xUrl={postCarryOnXUrl({ ...carry, label, perp, held }, signature)}
    />
  );
}

function ShareRow({ url, xUrl }: { url: string; xUrl: string }) {
  const [copied, setCopied] = useState<"" | "copied" | "failed">("");
  const copy = () => {
    navigator.clipboard.writeText(url).then(
      () => setCopied("copied"),
      () => setCopied("failed"),
    );
    setTimeout(() => setCopied(""), 2000);
  };
  return (
    <div className="share-trade">
      <span>Share this trade</span>
      <div className="share-row">
        <a className="share" href={xUrl} target="_blank" rel="noreferrer">
          Post on X <Icon name="external" />
        </a>
        <button className="share" onClick={copy}>
          {copied === "copied" ? <><Icon name="check" /> Link copied</> : copied === "failed" ? "Copy failed" : "Copy link"}
        </button>
      </div>
    </div>
  );
}
