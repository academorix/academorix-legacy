/** @type {import('next').NextConfig} */
const nextConfig = {
  agentRules: false,
  // tests/e2e builds into its own dir so it never collides with a running `next dev`.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  transpilePackages: [
    "@academorix/api",
    "@academorix/domain",
    "@academorix/brand",
    "@academorix/forms",
    "@academorix/analytics",
    "@academorix/emails",
  ],
  // @academorix/api has its own dev copy of react-query; force one instance so its hooks
  // share this app's QueryClientProvider context.
  turbopack: {
    resolveAlias: {
      "@tanstack/react-query": "./node_modules/@tanstack/react-query",
      // @academorix/forms and /analytics carry dev copies of HeroUI: one instance for the app.
      "@heroui/react": "./node_modules/@heroui/react",
    },
  },
};

export default nextConfig;
