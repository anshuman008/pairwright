// Current amounts and CoinGecko prices for an open hedge's basket, so the UI
// can tell whether the Phoenix short still matches the wallet.
import { connection, type NextRequest } from "next/server";
import { basketNow, validOwner } from "@/lib/server/wallet-hedge";

export async function GET(request: NextRequest) {
  await connection();
  const params = request.nextUrl.searchParams;
  const owner = params.get("owner")?.trim() ?? "";
  const mints = (params.get("mints") ?? "").split(",").filter(validOwner).slice(0, 50);
  if (!validOwner(owner) || !mints.length)
    return Response.json({ error: "Pass a wallet address and up to 50 token mints." }, { status: 400 });
  try {
    return Response.json({ asOf: Date.now(), holdings: await basketNow(owner, mints) });
  } catch (e) {
    return Response.json({ error: String((e as Error).message ?? e) }, { status: 502 });
  }
}
