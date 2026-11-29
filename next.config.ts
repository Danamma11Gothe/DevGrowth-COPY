import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The e2e tests build into their own folder (.next-e2e) so a running
  // `npm run dev` (which uses .next) is never overwritten.
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
