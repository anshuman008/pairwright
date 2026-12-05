import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
