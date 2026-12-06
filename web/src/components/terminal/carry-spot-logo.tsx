"use client";

import Image from "next/image";
import { useState } from "react";
import { CARRY_ASSETS } from "@/lib/phoenix/carry";
import type { MarketInfo } from "@/lib/phoenix/markets";
import { Logo } from "./shared";
import tokenIcons from "./carry-spot-icons.json";

// Spot artwork from Jupiter token metadata, keyed by mint to distinguish wrappers.
const icons: Readonly<Record<string, string>> = tokenIcons;

export function CarrySpotLogo({
  mint,
  symbol,
  market,
}: {
  mint: string;
  symbol: string;
  market?: MarketInfo;
}) {
  const [failed, setFailed] = useState<string>();
  const preset = CARRY_ASSETS.find((asset) => asset.spotMint === mint);
  const src = preset ? `/assets/${preset.id}.webp` : icons[mint];
  return src && src !== failed ? (
    <Image
      className="carry-spot-logo"
      src={src}
      width={40}
      height={40}
      alt=""
      unoptimized
      onError={() => setFailed(src)}
    />
  ) : (
    <Logo symbol={symbol} market={market} />
  );
}
