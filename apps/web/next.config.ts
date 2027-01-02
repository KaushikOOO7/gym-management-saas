import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  ...(process.env.NODE_ENV === "production" ? { output: "standalone" as const } : {}),
  outputFileTracingRoot: process.cwd(),
  reactStrictMode: true
};

export default nextConfig;
