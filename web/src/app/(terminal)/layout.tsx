import type { ReactNode } from "react";
import "../shell.css";
import "../terminal-panels.css";
import "../market-picker.css";
import { Providers } from "@/components/providers";
import { ExecutionProvider } from "@/components/terminal/execution";
import { TerminalShell } from "@/components/terminal/header";
import { AccountProvider } from "@/components/terminal/shared";

export default function TerminalLayout({ children }: { children: ReactNode }) {
  return (
    <Providers>
      <AccountProvider>
        <ExecutionProvider>
          <TerminalShell>{children}</TerminalShell>
        </ExecutionProvider>
      </AccountProvider>
    </Providers>
  );
}
