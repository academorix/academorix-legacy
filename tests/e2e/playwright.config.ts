import { defineConfig, devices } from "@playwright/test";

/*
 * Academorix end-to-end journeys.
 *
 *   console         apps/console — a fresh `vite build` served by `vite preview` on :4200
 *                   (or `vite dev` on :4201 with E2E_CONSOLE_DEV=1, for a fast local loop)
 *   console-mobile  the same build at 375px — the smoke pass over key pages
 *   landing         apps/web — `next build` + `next start` on :4100, built into its own
 *                   dist dir (.next-e2e) so it never collides with a running `next dev`
 *
 * The console runs on the in-memory fixture adapter: data resets on every full page load.
 * Journeys that must see their own writes (audit log, transfer → approve) navigate inside
 * the SPA (`spaGoto`) instead of `page.goto`.
 *
 * Ports 3100 / 3200 belong to the developers' dev servers — never used here.
 */

const CI = Boolean(process.env.CI);
const CONSOLE_DEV = process.env.E2E_CONSOLE_DEV === "1";
const CONSOLE_PORT = CONSOLE_DEV ? 4201 : 4200;
const LANDING_PORT = 4100;
const consoleDist = "../../tests/e2e/.cache/console";

export const CONSOLE_URL = `http://localhost:${CONSOLE_PORT}`;
export const LANDING_URL = `http://localhost:${LANDING_PORT}`;

const only = process.env.E2E_ONLY; // "console" | "landing" — start just one server

const consoleServer = {
  command: CONSOLE_DEV
    ? `pnpm --dir ../../apps/console exec vite --port ${CONSOLE_PORT} --strictPort`
    : `pnpm --dir ../../apps/console exec vite build --outDir ${consoleDist} --emptyOutDir --logLevel warn && pnpm --dir ../../apps/console exec vite preview --outDir ${consoleDist} --port ${CONSOLE_PORT} --strictPort`,
  url: CONSOLE_URL,
  reuseExistingServer: !CI,
  timeout: 300_000,
  stdout: "ignore" as const,
  stderr: "pipe" as const,
};

const landingServer = {
  command: `NEXT_DIST_DIR=${CI ? ".next" : ".next-e2e"} pnpm --dir ../../apps/web exec next build && NEXT_DIST_DIR=${CI ? ".next" : ".next-e2e"} pnpm --dir ../../apps/web exec next start -p ${LANDING_PORT}`,
  url: LANDING_URL,
  reuseExistingServer: !CI,
  timeout: 400_000,
  stdout: "ignore" as const,
  stderr: "pipe" as const,
  // The forms route must never reach Resend from a test run.
  // SANITY_DISABLED serves the local TS content, so runs never depend on the Sanity CDN.
  env: { RESEND_API_KEY: "", SANITY_DISABLED: "1", NEXT_TELEMETRY_DISABLED: "1" },
};

export default defineConfig({
  testDir: ".",
  outputDir: "test-results",
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 2 : 0,
  workers: CI ? 2 : 4,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: CI
    ? [
        ["github"],
        ["html", { open: "never" }],
        ["json", { outputFile: "test-results/results.json" }],
      ]
    : [
        ["list"],
        ["html", { open: "never" }],
        ["json", { outputFile: "test-results/results.json" }],
      ],
  use: {
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    // The console registers a PWA service worker; it would bypass page.route() mocks.
    serviceWorkers: "block",
    locale: "en-GB",
    timezoneId: "Asia/Dubai",
  },
  projects: [
    {
      name: "console-setup",
      testDir: "./console",
      testMatch: /auth\.setup\.ts/,
      use: { ...devices["Desktop Chrome"], baseURL: CONSOLE_URL },
    },
    {
      name: "console",
      testDir: "./console",
      testIgnore: /mobile-smoke\.spec\.ts/,
      dependencies: ["console-setup"],
      use: {
        ...devices["Desktop Chrome"],
        baseURL: CONSOLE_URL,
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "console-firefox",
      testDir: "./console",
      testIgnore: /mobile-smoke\.spec\.ts/,
      dependencies: ["console-setup"],
      use: {
        ...devices["Desktop Firefox"],
        baseURL: CONSOLE_URL,
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "console-webkit",
      testDir: "./console",
      testIgnore: /mobile-smoke\.spec\.ts/,
      dependencies: ["console-setup"],
      use: {
        ...devices["Desktop Safari"],
        baseURL: CONSOLE_URL,
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "console-mobile",
      testDir: "./console",
      testMatch: /mobile-smoke\.spec\.ts/,
      dependencies: ["console-setup"],
      use: {
        ...devices["Desktop Chrome"],
        baseURL: CONSOLE_URL,
        viewport: { width: 375, height: 812 },
        hasTouch: true,
      },
    },
    {
      name: "landing",
      testDir: "./landing",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: LANDING_URL,
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "landing-firefox",
      testDir: "./landing",
      use: {
        ...devices["Desktop Firefox"],
        baseURL: LANDING_URL,
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "landing-webkit",
      testDir: "./landing",
      use: {
        ...devices["Desktop Safari"],
        baseURL: LANDING_URL,
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "landing-mobile",
      testDir: "./landing",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: LANDING_URL,
        viewport: { width: 375, height: 812 },
        hasTouch: true,
      },
    },
  ],
  webServer:
    only === "console"
      ? [consoleServer]
      : only === "landing"
        ? [landingServer]
        : [consoleServer, landingServer],
});
