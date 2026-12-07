import PairwrightApp from "@/components/pairwright-v2/PairwrightApp";

export const metadata = { title: "Carry · Pairwright" };

export default function CarryPage() {
  return <PairwrightApp initialView="terminal" initialTab="scanner" />;
}
