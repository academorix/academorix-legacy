import { defineConfig } from "@playwright/test";

/* Standalone config for sites-revamp-axe.test.ts: no web server (the sites dev server is already up). */
export default defineConfig({
  testDir: "../a11y",
  testMatch: /\/sites-revamp-[^/]*\.test\.ts$/,
  timeout: 90_000,
  workers: 1,
  reporter: [["list"]],
  use: {
    trace: "off",
    // The widget host page (localhost) frames the site (elite.localhost): Chrome's local-network
    // checks would block that loopback to loopback frame.
    launchOptions: {
      args: [
        "--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessSendPreflights,BlockInsecurePrivateNetworkRequests",
      ],
    },
  },
});
