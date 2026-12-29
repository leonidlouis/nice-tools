import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
        { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
        { key: "Referrer-Policy", value: "no-referrer" },
      ],
    },
  ],
  // Tools lived under /tools/ until December 2026. Search results and bookmarks still point there.
  redirects: async () => [
    { source: "/tools", destination: "/", permanent: true },
    { source: "/tools/:slug", destination: "/:slug", permanent: true },
  ],
};

export default nextConfig;
