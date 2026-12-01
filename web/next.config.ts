import type { NextConfig } from "next";

const gateway = process.env.NEXT_PUBLIC_PINATA_GATEWAY || "gateway.pinata.cloud";
const dev = process.env.NODE_ENV !== "production";

// Images and fetches only from this site and the IPFS gateway (token creators cannot make visitors'
// browsers load their own hosts); no framing by other sites (clickjacking); Android's Mobile Wallet
// Adapter talks to the wallet app over a local websocket.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: https://${gateway}`,
  `connect-src 'self' https://${gateway} ws://localhost:* ws://127.0.0.1:*${dev ? " ws:" : ""}`,
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const config: NextConfig = {
  transpilePackages: ["@lean-launchpad/client"],
  // the link-preview cards read these at run time (lib/server/card.tsx)
  outputFileTracingIncludes: {
    "/opengraph-image": ["./assets/fonts/*.ttf", "./public/leanpad-logo.svg"],
    "/token/[mint]/opengraph-image": ["./assets/fonts/*.ttf", "./public/leanpad-logo.svg"],
  },
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default config;
