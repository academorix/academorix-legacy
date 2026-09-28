/** @type {import('next').NextConfig} */
const nextConfig = {
  agentRules: false,
  transpilePackages: ["@academorix/api", "@academorix/domain", "@academorix/brand"],
  // @academorix/api has its own dev copy of react-query; force one instance so its hooks
  // share this app's QueryClientProvider context.
  turbopack: {
    resolveAlias: {
      "@tanstack/react-query": "./node_modules/@tanstack/react-query",
    },
  },
};

export default nextConfig;
