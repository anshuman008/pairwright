import type { Metadata } from "next";
import PairwrightApp from "@/components/pairwright-v2/PairwrightApp";

const canonical = "https://www.pairwright.xyz";
const description =
  "Trade perp pairs, hedge JitoSOL you already hold, and monitor funding and margin on Solana.";

export const metadata: Metadata = {
  title: "Pairwright | Perp pairs and hedges on Solana",
  description,
  alternates: { canonical },
  openGraph: {
    title: "Pairwright",
    description,
    url: canonical,
    images: [
      {
        url: canonical + "/brand/pairwright-social.png",
        width: 1500,
        height: 500,
        alt: "Pairwright · Pair trades and hedges on Solana",
      },
    ],
  },
  twitter: { card: "summary_large_image" },
};

export default function LandingPage() {
  return <PairwrightApp initialView="landing" />;
}
