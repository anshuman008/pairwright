import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "@/components/providers";
import { Header } from "@/components/terminal/header";
import { AccountProvider } from "@/components/terminal/shared";

import { ExecutionProvider } from "@/components/terminal/execution";
export const metadata: Metadata = {
  title: "Pairwright · Phoenix perps",
  description:
    "Trade long/short pairs on Phoenix in one atomic Solana transaction.",
  icons: { icon: "/icon.svg" },
};
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <AccountProvider>
            <ExecutionProvider>
              <Header />
              {children}
            </ExecutionProvider>
          </AccountProvider>
        </Providers>
      </body>
    </html>
  );
}
