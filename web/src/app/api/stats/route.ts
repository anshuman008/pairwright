// Pairwright usage as JSON, computed from routed Phoenix transactions (see lib/server/builder-stats).
// Off until STATS_PUBLIC=true, then public: totals and daily series. With the admin key (?key= or x-stats-key), also the recent trades with wallets.
import { connection } from "next/server";
import { builderStats, isStatsAdmin, publicStats, statsPublic } from "@/lib/server/builder-stats";

export async function GET(request: Request) {
  await connection();
  const key = request.headers.get("x-stats-key") ?? new URL(request.url).searchParams.get("key");
  const admin = isStatsAdmin(key);
  if (!admin && !statsPublic()) return Response.json({ error: "Not found" }, { status: 404 });
  try {
    const stats = await builderStats();
    return Response.json(admin ? stats : publicStats(stats), {
      headers: {
        "cache-control": admin ? "private, no-store" : "public, s-maxage=300, stale-while-revalidate=900",
      },
    });
  } catch (e) {
    return Response.json({ error: String((e as Error)?.message ?? e) }, { status: 502 });
  }
}
