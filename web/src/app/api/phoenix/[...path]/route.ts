// Same-origin proxy for the public Phoenix perps API (avoids browser CORS
// issues). Only the /v1 namespace is forwarded.
const PHOENIX_API = "https://perp-api.phoenix.trade";

async function forward(request: Request, path: string[]) {
  if (path[0] !== "v1") return Response.json({ error: "not found" }, { status: 404 });
  const { search } = new URL(request.url);
  const url = `${PHOENIX_API}/${path.map(encodeURIComponent).join("/")}${search}`;
  const init: RequestInit = {
    method: request.method,
    headers: { accept: "application/json", "content-type": "application/json" },
  };
  if (request.method === "POST") init.body = await request.text();
  const res = await fetch(url, init);
  return new Response(res.body, {
    status: res.status,
    headers: { "content-type": res.headers.get("content-type") ?? "application/json" },
  });
}

export async function GET(request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(request, (await ctx.params).path);
}

export async function POST(request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(request, (await ctx.params).path);
}
