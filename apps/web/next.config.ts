import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

/**
 * Build Content-Security-Policy connect-src from public API origin.
 * Production must not rely on localhost API hosts alone.
 * Secrets never appear here — only public HTTPS origins.
 */
function buildConnectSrc(): string {
  const origins = new Set<string>([
    "'self'",
    "https://testrpc.xlayer.tech",
    "https://*.walletconnect.com",
    "https://*.walletconnect.org",
    "wss://*.walletconnect.com",
    "wss://*.walletconnect.org",
    "https://*.web3modal.com",
    "https://*.web3modal.org",
  ]);

  const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  if (apiBase) {
    try {
      const u = new URL(apiBase);
      if (u.protocol === "https:" || u.protocol === "http:") {
        origins.add(u.origin);
      }
    } catch {
      // Invalid URL ignored; build still succeeds with self + wallet origins.
    }
  }

  // Local/dev tooling only — never the sole production API origin.
  if (!isProd) {
    origins.add("http://localhost:4000");
    origins.add("http://127.0.0.1:4000");
  }

  return `connect-src ${[...origins].join(" ")}`;
}

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=()",
  },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      // Wallet RPC + WalletConnect + configured public API origin (testnet X Layer).
      buildConnectSrc(),
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; "),
  },
];

if (isProd) {
  securityHeaders.push({
    key: "Strict-Transport-Security",
    value: "max-age=31536000; includeSubDomains",
  });
}

const nextConfig: NextConfig = {
  // Production packaging (Phase 9-B): minimal runtime image via Next standalone output.
  // Changing NEXT_PUBLIC_* requires rebuilding the web image.
  output: "standalone",
  transpilePackages: [
    "@agentlint/ui",
    "@agentlint/shared",
    "@agentlint/payments",
    "@rainbow-me/rainbowkit",
  ],
  poweredByHeader: false,
  // Playwright and local tooling often hit 127.0.0.1 while the dev server binds to localhost.
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  // Production source maps: disabled in client bundles (default). Server maps not shipped to browser.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      {
        source: "/reports/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Cache-Control", value: "private, no-store" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
      {
        source: "/audits/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Cache-Control", value: "no-store" },
        ],
      },
    ];
  },
};

export default nextConfig;
