import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/libri/\\[id\\]/stampa/genera": [
      "./node_modules/@fontsource/lora/files/lora-latin*-{400,700}-{normal,italic}.woff",
      "./node_modules/@fontsource/cormorant-garamond/files/cormorant-garamond-latin*-700-normal.woff",
    ],
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "4mb",
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "X-Robots-Tag",
            value: "noindex, nofollow, noarchive",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
