import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Stops Next.js from adding its own upgrade instructions to AGENTS.md.
    agentUpgrade: false,
  },
};

export default nextConfig;
