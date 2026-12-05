import path from "node:path";
import type { NextConfig } from "next";

// The findings live outside web/ (../data/findings), so the tracing root is the repo root.
const repoRoot = path.join(import.meta.dirname, "..");
const nextConfig: NextConfig = {
  outputFileTracingRoot: repoRoot,
  turbopack: { root: repoRoot },
};
export default nextConfig;
