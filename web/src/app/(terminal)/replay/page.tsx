import "../controls.scss";
import "./replay.css";
import { CarryReplay } from "@/components/terminal/carry-replay";
import "../carry/carry.css";
export const metadata = { title: "JitoSOL hedge replay · Pairwright" };
export default function ReplayPage() {
  return <CarryReplay />;
}
