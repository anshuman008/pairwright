import type { ReactNode } from "react";
import { Info } from "lucide-react";

export function TicketEstimate({
  label,
  description,
  children,
}: {
  label: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className="ticket-estimate">
      <dt>
        <details>
          <summary>
            {label}
            <Info size={13} strokeWidth={1.5} aria-hidden="true" />
          </summary>
          <p>{description}</p>
        </details>
      </dt>
      <dd>{children}</dd>
    </div>
  );
}
