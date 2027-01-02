import type { NextConfig } from "next";
import withSerwistInit from "@serwist/next";
import { version } from "./package.json";

import bundleAnalyzer from "@next/bundle-analyzer";
import { contentSecurityPolicyHeader } from "@/lib/security/csp";

const withBundleAnalyzer = bundleAnalyzer({
  enabled: process.env.ANALYZE === "true",
  openAnalyzer: true,
});

const withSerwist = withSerwistInit({
  swSrc: "app/sw.ts",
  swDest: "public/sw.js",
  disable:
    process.env.NODE_ENV === "development" && process.env.ENABLE_PWA !== "true",
  cacheOnNavigation: true,
  globPublicPatterns: ["**/!(*.wasm)"],
});

const isMobile = process.env.NEXT_PUBLIC_IS_CAPACITOR === "true";
const isSelfHosted = process.env.NEXT_PUBLIC_DEPLOYMENT_MODE === "self-hosted";
const isStaticExport = isMobile || isSelfHosted;

const isTurbopack = process.env.TURBOPACK === "1";

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_APP_VERSION: version,
  },
  allowedDevOrigins: process.env.LAN_DEV_ORIGIN
    ? [process.env.LAN_DEV_ORIGIN]
    : [],
  output: isStaticExport ? "export" : undefined,
  images: {
    unoptimized: isStaticExport,
  },
  turbopack: {},
  reactCompiler: true,
  poweredByHeader: false,
  experimental: {
    agentUpgrade: "security",
    cpus: 2,
    webpackMemoryOptimizations: true,
    staleTimes: {
      dynamic: 1800,
      static: 1800,
    },
  },
  ...(isStaticExport
    ? {}
    : {
        async headers() {
          const staticFallbackCsp = contentSecurityPolicyHeader({
            supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
            mode:
              process.env.CSP_MODE === "report-only"
                ? "report-only"
                : undefined,
            staticFallback: true,
          });

          return [
            {
              source: "/:path*",
              headers: [
                { key: "X-Frame-Options", value: "DENY" },
                { key: "X-Content-Type-Options", value: "nosniff" },
                ...(process.env.NODE_ENV === "production"
                  ? [
                      {
                        key: "Strict-Transport-Security",
                        value: "max-age=63072000; includeSubDomains",
                      },
                    ]
                  : []),
              ],
            },
            {
              source: "/sw.js",
              headers: [staticFallbackCsp],
            },
            {
              source: "/swe-worker-:hash.js",
              headers: [staticFallbackCsp],
            },
            {
              source: "/:path*.html",
              headers: [staticFallbackCsp],
            },
            {
              source: "/:path*.svg",
              headers: [staticFallbackCsp],
            },
            {
              source: "/changelog.json",
              headers: [
                {
                  key: "Cache-Control",
                  value: "public, no-cache, must-revalidate",
                },
              ],
            },
            {
              source: "/changelog-version.json",
              headers: [
                {
                  key: "Cache-Control",
                  value: "public, no-cache, must-revalidate",
                },
              ],
            },
          ];
        },
      }),
};

const config = withBundleAnalyzer(
  isTurbopack ? nextConfig : withSerwist(nextConfig),
);

export default config;
