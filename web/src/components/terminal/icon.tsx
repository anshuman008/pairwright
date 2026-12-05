type Name =
  | "arrow-left-right"
  | "layers"
  | "briefcase"
  | "clock-history"
  | "wallet2"
  | "activity"
  | "exclamation-triangle"
  | "arrow-up-right"
  | "box-arrow-in-right"
  | "flag"
  | "sliders"
  | "check2-circle";

export function Icon({ name }: { name: Name }) {
  return (
    <svg
      className="terminal-icon"
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
    >
      <use href={`/icons/terminal.svg#${name}`} />
    </svg>
  );
}
