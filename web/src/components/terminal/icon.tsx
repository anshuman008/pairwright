import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  BriefcaseBusiness,
  ChartCandlestick,
  ChartSpline,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  ExternalLink,
  Flag,
  History,
  Layers2,
  LogIn,
  Plus,
  Search,
  SearchX,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  Wallet,
  X,
} from "lucide-react";

const icons = {
  activity: Activity,
  next: ArrowRight,
  launch: ArrowUpRight,
  portfolio: BriefcaseBusiness,
  trade: ChartCandlestick,
  chart: ChartSpline,
  check: Check,
  down: ChevronDown,
  previous: ChevronLeft,
  forward: ChevronRight,
  settled: CircleCheck,
  external: ExternalLink,
  flag: Flag,
  history: History,
  layers: Layers2,
  entry: LogIn,
  add: Plus,
  search: Search,
  empty: SearchX,
  long: TrendingUp,
  short: TrendingDown,
  alert: TriangleAlert,
  wallet: Wallet,
  close: X,
};

export function Icon({ name }: { name: keyof typeof icons }) {
  const Glyph = icons[name];
  return (
    <Glyph
      className="terminal-icon"
      size={16}
      strokeWidth={1.75}
      aria-hidden="true"
    />
  );
}
