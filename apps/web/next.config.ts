import type { NextConfig } from "next";

// Use IPv4 for local Windows development. The API binds to 0.0.0.0 and
// resolving localhost to ::1 can make Next's server-side rewrite hang.
const apiInternalUrl = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:3001";

const nextConfig: NextConfig = {
  async rewrites() {
    if (process.env.NEXT_PUBLIC_API_BASE_URL) return [];
    return [
      {
        source: "/api/v1/:path*",
        destination: `${apiInternalUrl}/api/v1/:path*`
      },
      {
        // Backward-compatible alias for older UI bundles that still call /api/ai.
        source: "/api/ai/:path*",
        destination: `${apiInternalUrl}/api/v1/ai/:path*`
      }
    ];
  }
};

export default nextConfig;
