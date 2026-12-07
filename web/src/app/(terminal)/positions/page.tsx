import PairwrightApp from "@/components/pairwright-v2/PairwrightApp";

export const metadata = { title: "Positions · Pairwright" };

export default function PositionsPage() {
  return <PairwrightApp initialView="terminal" initialTab="positions" />;
}
