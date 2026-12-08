"use client";
// Shown after a pair opens: share the confirmed trade as a link or an X post.
import { useState } from "react";
import type { ResolvedLeg } from "@/lib/phoenix/pair";
import type { StatLeg } from "@/lib/phoenix/pair-stats";
import { postOnXUrl, shareUrl } from "@/lib/phoenix/share";
import { Icon } from "./icon";

export function ShareTrade({ legs, signature }: { legs: ResolvedLeg[]; signature?: string | null }) {
  const [copied, setCopied] = useState<"" | "copied" | "failed">("");
  const stat: StatLeg[] = legs.map((l) => ({ symbol: l.symbol, side: l.side, amount: l.notional.toFixed(2) }));
  const copy = () => {
    navigator.clipboard.writeText(shareUrl(stat, signature)).then(
      () => setCopied("copied"),
      () => setCopied("failed"),
    );
    setTimeout(() => setCopied(""), 2000);
  };
  return (
    <div className="share-trade">
      <span>Share this trade</span>
      <div className="share-row">
        <a className="share" href={postOnXUrl(stat, signature)} target="_blank" rel="noreferrer">
          Post on X <Icon name="external" />
        </a>
        <button className="share" onClick={copy}>
          {copied === "copied" ? <><Icon name="check" /> Link copied</> : copied === "failed" ? "Copy failed" : "Copy link"}
        </button>
      </div>
    </div>
  );
}
