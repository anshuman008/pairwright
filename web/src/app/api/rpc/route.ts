// JSON-RPC proxy so the Helius key stays server-side. Only methods the app
// actually needs are forwarded.
const ALLOWED = new Set([
  "getAccountInfo",
  "getBalance",
  "getBlockHeight",
  "getEpochInfo",
  "getFeeForMessage",
  "getLatestBlockhash",
  "getMinimumBalanceForRentExemption",
  "getMultipleAccounts",
  "getRecentPrioritizationFees",
  "getSignatureStatuses",
  "getSlot",
  "getTokenAccountBalance",
  "getTokenAccountsByOwner",
  "getTokenSupply",
  "getTransaction",
  "isBlockhashValid",
  "sendTransaction",
  "simulateTransaction",
]);

type RpcCall = { method?: unknown };

export async function POST(request: Request) {
  const upstream = process.env.SOLANA_RPC_URL;
  if (!upstream) return Response.json({ error: "SOLANA_RPC_URL not configured" }, { status: 500 });

  const body = await request.text();
  let parsed: RpcCall | RpcCall[];
  try {
    parsed = JSON.parse(body);
  } catch {
    return Response.json({ error: "invalid JSON" }, { status: 400 });
  }
  const calls = Array.isArray(parsed) ? parsed : [parsed];
  if (calls.length === 0 || calls.length > 20) {
    return Response.json({ error: "batch size must be 1-20" }, { status: 400 });
  }
  const blocked = calls.find((c) => typeof c.method !== "string" || !ALLOWED.has(c.method));
  if (blocked) return Response.json({ error: `method not allowed: ${String(blocked.method)}` }, { status: 403 });

  const res = await fetch(upstream, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
  return new Response(res.body, {
    status: res.status,
    headers: { "content-type": res.headers.get("content-type") ?? "application/json" },
  });
}
