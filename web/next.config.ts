import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // One switch for the stats page, its API and the sidebar link (inlined into the client at build time).
  env: { NEXT_PUBLIC_STATS_PUBLIC: process.env.STATS_PUBLIC ?? "false" },
  async rewrites() {
    return {
      beforeFiles: ["www.pairwright.xyz", "pairwright.xyz"].map((value) => ({
        source: "/",
        has: [{ type: "host", value }],
        destination: "/landing",
      })),
    };
  },
  serverExternalPackages: ["web-push", "@triton-one/yellowstone-grpc"],
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    // Repo has its own lockfile; don't infer a root from ~/pnpm-lock.yaml.
    root: __dirname,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
