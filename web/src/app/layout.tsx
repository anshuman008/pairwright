import type { Metadata } from "next";
import { PageAnalytics } from "./analytics";
import "@fontsource-variable/dm-sans/standard.css";
import "@fontsource-variable/geist/index.css";
import "./globals.css";
export const metadata: Metadata = {
  title: "Pairwright · Phoenix perps",
  description:
    "Trade long/short pairs on Phoenix in one atomic Solana transaction.",
};
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>
        {children}
        {/* Enable Web Analytics for the project in Vercel. */}
        <PageAnalytics />
      </body>
    </html>
  );
}
