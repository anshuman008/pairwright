import { Suspense } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import { Carry } from "@/components/terminal/carry";
import { resolveCarryAsset, SPOT_MARKETS } from "@/lib/phoenix/carry-scanner";
import { carryShareQuery } from "@/lib/phoenix/share";
import "./carry.css";

/** Shared carry links (/carry?asset=…) get their own title and preview card. */
export async function generateMetadata({ searchParams }: PageProps<"/carry">): Promise<Metadata> {
  const params = await searchParams;
  const id = typeof params.asset === "string" ? params.asset : null;
  const asset = id ? resolveCarryAsset(id) : undefined;
  if (!asset) return { title: "Carry · Pairwright" };
  const spotPerp = SPOT_MARKETS.find((m) => m.spotMint === asset.spotMint)?.perp ?? asset.perp;
  const kind = asset.id !== "jitosol" && asset.id !== "spyx" && spotPerp !== asset.perp ? "hedge" : "carry";
  const title = `${asset.label} ${kind} · Pairwright`;
  const description = `${asset.label} in the wallet, ${asset.perp} short on Phoenix. Both legs open in one Solana transaction.`;
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
  const num = (v: unknown) => (typeof v === "string" ? Number(v) : undefined);
  const query = carryShareQuery(
    { asset: asset.id, usd: num(params.usd), short: num(params.short) },
    typeof params.tx === "string" ? params.tx : null,
  );
  const image = { url: `${origin}/api/og/carry?${query}`, width: 1200, height: 630, alt: title };
  return {
    title,
    description,
    openGraph: { title, description, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

// The metadata above reads the URL, so the page has intentional request-time content.
async function Connection() {
  await connection();
  return null;
}

export default function CarryPage() {
  return (
    <>
      <Carry />
      <Suspense fallback={null}>
        <Connection />
      </Suspense>
    </>
  );
}
