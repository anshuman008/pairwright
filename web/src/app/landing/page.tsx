import type { Metadata } from "next";
import Image from "next/image";
import { ArrowRight, ArrowUpRight, ChartCandlestick, History, Layers2, ShieldCheck } from "lucide-react";
import "./landing.css";

const terminal = "https://app.pairwright.xyz";
const social = "https://x.com/pairwright";
const canonical = "https://www.pairwright.xyz";
const description = "Trade perp pairs, hedge JitoSOL you already hold, and monitor funding and margin on Solana.";

export const metadata: Metadata = {
  title: "Pairwright | Perp pairs and hedges on Solana",
  description,
  alternates: { canonical },
  openGraph: {
    title: "Pairwright",
    description,
    url: canonical,
    images: [{ url: canonical + "/brand/pairwright-social.png", width: 1500, height: 500, alt: "Pairwright · Pair trades and hedges on Solana" }],
  },
  twitter: { card: "summary_large_image" },
};

const workflows = [
  {
    title: "Trade the spread",
    description: "Build a two-to-four-leg long–short basket on Phoenix. Review each size and price limit, then sign one transaction for the basket.",
    href: terminal,
    action: "Build a pair",
    icon: ChartCandlestick,
  },
  {
    title: "Hedge the JitoSOL you hold",
    description: "Size a SOL short against the JitoSOL in your wallet. Compare margin, fees and funding before you sign, then remove the short when you choose.",
    href: terminal + "/carry",
    action: "Explore Carry",
    icon: Layers2,
  },
  {
    title: "See what the hedge costs",
    description: "Track posted funding, account margin and estimated exit P&L. See what closing on current quotes would return.",
    href: terminal + "/positions",
    action: "View Positions",
    icon: ShieldCheck,
  },
];

export default function LandingPage() {
  return (
    <div className="landing-site" id="top">
      <header className="landing-header">
        <div className="landing-wrap landing-navigation">
          <a className="landing-brand" href="#top" aria-label="Pairwright home">
            <Image src="/icon.svg" width={32} height={32} alt="" unoptimized />
            Pairwright
          </a>
          <nav aria-label="Website">
            <a href="#workflows">Workflows</a>
            <a href={terminal + "/replay"}>Replay</a>
          </nav>
          <a className="landing-button landing-button-outline" href={terminal}>
            Launch app <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        </div>
      </header>

      <main>
        <section className="landing-hero" aria-labelledby="landing-title">
          <div className="landing-wrap landing-hero-grid">
            <div className="landing-hero-copy">
              <p className="landing-network"><span aria-hidden="true" /> Built on Solana</p>
              <h1 id="landing-title">Trade pairs.<span>Hedge what you hold.</span></h1>
              <p className="landing-intro">
                Open long–short baskets on Phoenix or hedge the JitoSOL in your wallet. See your fees, funding and margin in one terminal.
              </p>
              <div className="landing-actions">
                <a className="landing-button landing-button-primary" href={terminal}>
                  Launch app <ArrowUpRight size={18} aria-hidden="true" />
                </a>
                <a className="landing-replay-link" href={terminal + "/replay"}>
                  <History size={17} aria-hidden="true" /> Try the replay
                </a>
              </div>
            </div>

            <figure className="landing-terminal">
              <div className="landing-terminal-top">
                <span><span className="landing-terminal-dot" /> Pair terminal</span>
                <span>Phoenix perps</span>
              </div>
              <Image
                src="/brand/terminal-preview.jpg"
                alt="Pairwright showing the NVIDIA to AMD price ratio beside the two-leg Phoenix order ticket"
                width={1440}
                height={850}
                sizes="(max-width: 900px) 94vw, 64vw"
                preload
              />
            </figure>
          </div>
        </section>

        <section className="landing-workflows landing-wrap" id="workflows" aria-labelledby="workflow-title">
          <h2 id="workflow-title">From first quote to exit</h2>
          <div className="landing-workflow-grid">
            {workflows.map(({ title, description, href, action, icon: Icon }) => (
              <article className="landing-workflow" key={title}>
                <span className="landing-feature-icon"><Icon size={20} strokeWidth={1.65} aria-hidden="true" /></span>
                <h3>{title}</h3>
                <p>{description}</p>
                <a href={href}>{action} <ArrowRight size={15} aria-hidden="true" /></a>
              </article>
            ))}
          </div>
        </section>

        <section className="landing-wrap" aria-labelledby="replay-title">
          <div className="landing-replay">
            <div>
              <h2 id="replay-title">Replay a week of JitoSOL carry</h2>
              <p>Scrub through recorded prices and funding to see how the hedge and its margin behaved. No wallet needed.</p>
            </div>
            <a className="landing-button landing-button-outline" href={terminal + "/replay"}>
              Open 7-day replay <ArrowUpRight size={17} aria-hidden="true" />
            </a>
          </div>
        </section>
      </main>

      <footer className="landing-wrap landing-footer">
        <a className="landing-brand" href="#top" aria-label="Pairwright home">
          <Image src="/icon.svg" width={27} height={27} alt="" unoptimized />
          Pairwright
        </a>
        <a href={social}>Follow @pairwright on X <ArrowUpRight size={15} aria-hidden="true" /></a>
      </footer>
    </div>
  );
}
