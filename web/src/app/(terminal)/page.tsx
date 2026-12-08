import { Suspense } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import { Trade } from "@/components/terminal/trade";
import { decodeLegs } from "@/lib/phoenix/pair-stats";
import { shareQuery } from "@/lib/phoenix/share";
import "./order-ticket.css";

/** Shared pair links (/?legs=…) get their own title and preview card. */
export async function generateMetadata({ searchParams }: PageProps<"/">): Promise<Metadata> {
  const params = await searchParams;
  const legs = decodeLegs(typeof params.legs === "string" ? params.legs : null);
  if (!legs) return {};
  const names = (side: "long" | "short") =>
    legs.filter((l) => l.side === side).map((l) => l.symbol).join(" + ");
  const title = `Long ${names("long")} / Short ${names("short")} · Pairwright`;
  const description = "A Phoenix perp pair on Solana. Every leg opens in one transaction: all fill, or none do.";
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
  const image = { url: `${origin}/api/og/pair?${shareQuery(legs, typeof params.tx === "string" ? params.tx : null)}`, width: 1200, height: 630, alt: title };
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

export default function Home() {
  return (
    <>
      <Trade />
      <Suspense fallback={null}>
        <Connection />
      </Suspense>
    </>
  );
}
