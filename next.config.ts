import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  serverExternalPackages: ["@react-pdf/renderer"],
  // Receipt photos are shrunk on the phone first; this leaves room for a PDF receipt.
  experimental: { serverActions: { bodySizeLimit: "4.5mb" } },
};

export default nextConfig;
