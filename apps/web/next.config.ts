import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@agentlint/ui"],
  poweredByHeader: false,
};

export default nextConfig;
