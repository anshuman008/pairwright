import type { Metadata } from "next";
import "@fontsource-variable/dm-sans/standard.css";
import "@fontsource-variable/geist/index.css";
import "./globals.css";
import "./shell.css";
import "./terminal-panels.css";
import "./market-picker.css";
import { Providers } from "@/components/providers";
import { TerminalShell } from "@/components/terminal/header";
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
              <TerminalShell>{children}</TerminalShell>
            </ExecutionProvider>
          </AccountProvider>
        </Providers>
      </body>
    </html>
  );
}
