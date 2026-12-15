// Wallet Hedge analysis for one Solana wallet. CoinGecko calls happen here so
// the API key never reaches the browser. Results are shared for a minute per
// wallet, so refreshes and repeat visitors don't repeat the upstream work.
import { connection, type NextRequest } from "next/server";
import { analyzeWallet, validOwner } from "@/lib/server/wallet-hedge";
import type { WalletHedgeAnalysis } from "@/lib/hedge/types";

const TTL_MS = 60_000;
const results = new Map<string, { at: number; value: Promise<WalletHedgeAnalysis> }>();

export async function GET(request: NextRequest) {
  await connection();
  const owner = request.nextUrl.searchParams.get("owner")?.trim() ?? "";
  if (!validOwner(owner)) return Response.json({ error: "Enter a valid Solana wallet address." }, { status: 400 });

  let hit = results.get(owner);
  if (!hit || Date.now() - hit.at > TTL_MS) {
    hit = { at: Date.now(), value: analyzeWallet(owner) };
    results.set(owner, hit);
    if (results.size > 500) results.delete(results.keys().next().value as string);
  }
  try {
    return Response.json(await hit.value, { headers: { "cache-control": "private, max-age=30" } });
  } catch (e) {
    if (results.get(owner) === hit) results.delete(owner);
    return Response.json({ error: String((e as Error).message ?? e) }, { status: 502 });
  }
}
