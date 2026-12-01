import { defineConfig, devices, type Project } from "@playwright/test";

import { API_URL } from "./src/__tests__/api/support/env";
import { PREVIEW_API_URL } from "./src/__tests__/preview/support/env";
import { CONSOLE_URL as LIVE_CONSOLE_URL } from "./src/__tests__/support/live/env";

/*
 * Academorix end-to-end journeys.
 *
 *   console         apps/academorix/console — a fresh `vite build` served by `vite preview` on :4200
 *                   (or `vite dev` on :4201 with E2E_CONSOLE_DEV=1, for a fast local loop)
 *   console-mobile  the same build at 375px — the smoke pass over key pages
 *   landing         apps/academorix/landing — `next build` + `next start` on :4100, built into its own
 *                   dist dir (.next-e2e) so it never collides with a running `next dev`
 *
 * The console talks to the REAL local API (development default: http://localhost:4000), so
 * before a console run:
 *   1. `cd services && encore run`
 *   2. load the dev seed once with a demo password from your shell:
 *        curl -X POST http://localhost:4000/dev/seed -H 'content-type: application/json' \
 *          -d "{\"demoPassword\":\"$ACADEMORIX_DEMO_PASSWORD\"}"
 *   3. keep ACADEMORIX_DEMO_PASSWORD exported — the journeys sign in with it. Without it (a seed
 *      loaded with `{}`), a LOCAL API signs the personas in password-less (src/__tests__/support/dev-session.ts).
 * Writes persist in the local database between runs (re-seed, or reset the local DB, for a
 * clean slate). The console has no fixture mode.
 *
 * journeys       (journeys-setup + journeys) the apps against the REAL backend — no fixtures, no
 *                 servers started here: `encore run` (:4000, seeded) and the console dev server
 *                 (:3200) must already be up. URLs come from E2E_CONSOLE_URL / E2E_API_URL,
 *                 the demo password from ACADEMORIX_DEMO_PASSWORD. Run: `pnpm test:journeys`
 *                 (E2E_ONLY=journeys). See apps/academorix/docs/src/internal/runbooks/testing.md.
 *
 * oversight      (oversight + oversight-a11y + oversight-a11y-rtl) apps/oversight on the package's mock
 *                 server, no backend: a `VITE_OVERSIGHT_DATA=http VITE_OVERSIGHT_MOCK=1` build served by
 *                 `vite preview` on :4400 (E2E_OVERSIGHT_PORT moves it); the page answers its own calls through
 *                 the HTTP adapter (apps/e2e/oversight, ACA-819). Run: `pnpm e2e:oversight` (E2E_ONLY=oversight).
 *
 * api            (api-setup + api) the HTTP API on its own — no browser, no servers started here:
 *                 `encore run` (:4000, seeded) must already be up (packages/academorix/cli/src/core/scripts/api/api-e2e.sh does
 *                 that). Inventory sweeps + scenarios in apps/e2e/src/__tests__/api; findings land in
 *                 apps/e2e/src/__tests__/api/report/FINDINGS.md. Run: `pnpm academorix api e2e` (E2E_ONLY=api).
 *
 * Ports 3100 / 3200 belong to the developers' dev servers — never used by the fixture projects.
 */

const CI = Boolean(process.env.CI);
const CONSOLE_DEV = process.env.E2E_CONSOLE_DEV === "1";
// E2E_CONSOLE_PORT / E2E_LANDING_PORT give a CI row its own ports, so rows on one machine do not
// share :4200 / :4100. Rows that call the API keep the console on 4200 (a local origin the API allows).
const CONSOLE_PORT = Number(process.env.E2E_CONSOLE_PORT) || (CONSOLE_DEV ? 4201 : 4200);
const LANDING_PORT = Number(process.env.E2E_LANDING_PORT) || 4100;
const consoleDist = "../../apps/e2e/.cache/console";
// Oversight on the mock server: its own port and build dir (3400-3407 are the app's dev, Worker and harness ports).
const OVERSIGHT_PORT = Number(process.env.E2E_OVERSIGHT_PORT) || 4400;
const oversightDist = "../../apps/e2e/.cache/oversight-mock";

export const CONSOLE_URL = `http://localhost:${CONSOLE_PORT}`;
export const LANDING_URL = `http://localhost:${LANDING_PORT}`;
export const OVERSIGHT_URL = `http://localhost:${OVERSIGHT_PORT}`;

const only = process.env.E2E_ONLY; // "console" | "landing" — start just one server; "journeys" — none
// `playwright test --project=a11y[-rtl]` (figentra verify) and `--project=console-mocked` need the
// console server only.
const a11yOnly = process.argv.some(
  (a) => a.startsWith("--project=a11y") || a === "--project=console-mocked",
);

/** The console in Arabic: the locale key the app reads on boot, so every page renders dir=rtl. */
const arabicStorage = {
  cookies: [],
  origins: [
    { origin: CONSOLE_URL, localStorage: [{ name: "academorix.console.locale", value: "ar" }] },
  ],
};

/**
 * A build followed by a server, with the build's seconds on stderr (shown in the job log): the webServer timeouts
 * below (5 and 6.7 minutes) have no measured number behind them (hazard H37), so every run records its own.
 */
const timedBuild = (label: string, build: string, serve: string) =>
  `t0=$(date +%s); ${build} && echo "e2e: ${label} build took $(( $(date +%s) - t0 )) s" >&2 && ${serve}`;

const consoleServer = {
  command: CONSOLE_DEV
    ? `pnpm --dir ../academorix/console exec vite --port ${CONSOLE_PORT} --strictPort`
    : timedBuild(
        "console",
        `pnpm --dir ../academorix/console exec vite build --outDir ${consoleDist} --emptyOutDir --logLevel warn`,
        `pnpm --dir ../academorix/console exec vite preview --outDir ${consoleDist} --port ${CONSOLE_PORT} --strictPort`,
      ),
  url: CONSOLE_URL,
  reuseExistingServer: !CI,
  timeout: 300_000,
  stdout: "ignore" as const,
  stderr: "pipe" as const,
};

/**
 * Oversight on the package's mock server (ACA-819): the HTTP adapter with the page answering its own calls
 * (`VITE_OVERSIGHT_MOCK=1`, apps/oversight/oversight/src/functions/backend.function.ts). A development build flag: the build holds the
 * fixture, so it is built into apps/e2e/.cache only and never deployed (`check-no-fixtures --dist` would fail it).
 */
const oversightServer = {
  command: timedBuild(
    "oversight (mock server)",
    `VITE_OVERSIGHT_DATA=http VITE_OVERSIGHT_MOCK=1 pnpm --dir ../oversight/oversight exec vite build --outDir ${oversightDist} --emptyOutDir --logLevel warn`,
    `pnpm --dir ../oversight/oversight exec vite preview --outDir ${oversightDist} --port ${OVERSIGHT_PORT} --strictPort`,
  ),
  url: OVERSIGHT_URL,
  reuseExistingServer: !CI,
  timeout: 300_000,
  stdout: "ignore" as const,
  stderr: "pipe" as const,
};

const landingServer = {
  command: timedBuild(
    "landing",
    `NEXT_DIST_DIR=${CI ? ".next" : ".next-e2e"} pnpm --dir ../academorix/landing exec next build`,
    `NEXT_DIST_DIR=${CI ? ".next" : ".next-e2e"} pnpm --dir ../academorix/landing exec next start -p ${LANDING_PORT}`,
  ),
  url: LANDING_URL,
  reuseExistingServer: !CI,
  timeout: 400_000,
  stdout: "ignore" as const,
  stderr: "pipe" as const,
  // The forms route must never reach Resend from a test run.
  // SANITY_DISABLED serves the local TS content, so runs never depend on the Sanity CDN.
  // NEXT_PUBLIC_CONSOLE_URL: a build without it hides Sign in / Open dashboard (no console yet,
  // lib/marketing/site.ts); the suite runs as staging does, against the e2e console's origin.
  env: {
    RESEND_API_KEY: "",
    SANITY_DISABLED: "1",
    NEXT_TELEMETRY_DISABLED: "1",
    NEXT_PUBLIC_CONSOLE_URL: CONSOLE_URL,
    // A made-up certificate fingerprint (public data in production), so assetlinks.json serves.
    ANDROID_CERT_SHA256: Array.from({ length: 32 }, (_, i) => (i + 16).toString(16)).join(":"),
  },
};

/** The live-backend projects exist only when asked for (E2E_ONLY=journeys), so `pnpm academorix e2e all` is unchanged. */
const journeyProjects: Project[] = [
  {
    name: "journeys-setup",
    testDir: "./src/__tests__/journeys",
    testMatch: /auth\.setup\.ts/,
    use: { ...devices["Desktop Chrome"], baseURL: LIVE_CONSOLE_URL },
  },
  {
    name: "journeys",
    testDir: "./src/__tests__/journeys",
    testIgnore: /auth\.setup\.ts/,
    dependencies: ["journeys-setup"],
    timeout: 90_000,
    use: {
      ...devices["Desktop Chrome"],
      baseURL: LIVE_CONSOLE_URL,
      viewport: { width: 1440, height: 900 },
    },
  },
];

/** The API projects exist only when asked for (E2E_ONLY=api), so `pnpm academorix e2e all` is unchanged. */
/** Oversight in Arabic: the locale key the app reads on boot, so every page renders dir=rtl. */
const oversightArabicStorage = {
  cookies: [],
  origins: [
    {
      origin: OVERSIGHT_URL,
      localStorage: [{ name: "academorix.oversight.locale", value: "ar" }],
    },
  ],
};

/**
 * The Oversight projects exist only when asked for (E2E_ONLY=oversight), so `pnpm e2e` is unchanged:
 * the journeys over the new screens and the axe scan of `/`, the sign-in and `/register`, in English and
 * in Arabic, on the mock-server build (apps/e2e/oversight).
 */
const oversightProjects: Project[] = [
  {
    name: "oversight",
    testDir: "./src/__tests__/oversight",
    testIgnore: /a11y\.test\.ts/,
    timeout: 90_000,
    use: {
      ...devices["Desktop Chrome"],
      baseURL: OVERSIGHT_URL,
      viewport: { width: 1440, height: 900 },
    },
  },
  {
    name: "oversight-a11y",
    testDir: "./src/__tests__/oversight",
    testMatch: /a11y\.test\.ts/,
    timeout: 90_000,
    use: {
      ...devices["Desktop Chrome"],
      baseURL: OVERSIGHT_URL,
      viewport: { width: 1440, height: 900 },
    },
  },
  {
    name: "oversight-a11y-rtl",
    testDir: "./src/__tests__/oversight",
    testMatch: /a11y\.test\.ts/,
    timeout: 90_000,
    use: {
      ...devices["Desktop Chrome"],
      baseURL: OVERSIGHT_URL,
      viewport: { width: 1440, height: 900 },
      locale: "ar",
      storageState: oversightArabicStorage,
    },
  },
];

const apiProjects: Project[] = [
  {
    name: "api-setup",
    testDir: "./src/__tests__/api",
    testMatch: /harvest\.setup\.ts/,
    use: { baseURL: API_URL },
  },
  {
    name: "api",
    testDir: "./src/__tests__/api",
    testIgnore: /harvest\.setup\.ts/,
    dependencies: ["api-setup"],
    timeout: 120_000,
    retries: 0,
    use: { baseURL: API_URL, trace: "off", screenshot: "off" },
  },
];

/** The mobile API-contract project exists only when asked for (E2E_ONLY=mobile-contract): request context, no servers. */
const mobileContractProjects: Project[] = [
  {
    // Spec 050 task 4.5: fails naming the seed data the journeys need (seed-expectations.ts).
    name: "mobile-journeys-setup",
    testDir: "./src/__tests__/mobile-contract",
    testMatch: /journeys\.setup\.ts/,
    retries: 0,
    use: { baseURL: API_URL, trace: "off", screenshot: "off" },
  },
  {
    name: "mobile-contract",
    testDir: "./src/__tests__/mobile-contract",
    testIgnore: /journeys\.setup\.ts/,
    dependencies: ["mobile-journeys-setup"],
    timeout: 120_000,
    retries: 0,
    use: { baseURL: API_URL, trace: "off", screenshot: "off" },
  },
];

/**
 * The pilot projects exist only when asked for (E2E_ONLY=pilot; packages/academorix/cli/src/core/scripts/ci/full-checks.sh pilot,
 * full-checks.yml): `encore run` (:4000, seeded) must already be up. "pilot" is the people import
 * through the console (a fresh build, started below, owner persona from console-setup); "pilot-api"
 * reads the family billing view without a browser.
 */
const pilotProjects: Project[] = [
  {
    name: "pilot",
    testDir: "./src/__tests__/pilot",
    testMatch: /import\.test\.ts/,
    dependencies: ["console-setup"],
    use: {
      ...devices["Desktop Chrome"],
      baseURL: CONSOLE_URL,
      viewport: { width: 1440, height: 900 },
    },
  },
  {
    name: "pilot-api",
    testDir: "./src/__tests__/pilot",
    testMatch: /family-billing-view\.test\.ts/,
    timeout: 120_000,
    retries: 0,
    use: { baseURL: API_URL, trace: "off", screenshot: "off" },
  },
];

/**
 * The preview project exists only when asked for (E2E_ONLY=preview, row 14.25): a pull request's
 * Encore preview environment, where every provider is fake (services/platform/service-kit/provider-mode.ts). It
 * reads codes and links from the recorded inbox and replays signed provider webhooks; no browser,
 * no servers started here. URL from E2E_PREVIEW_API_URL or E2E_PREVIEW_PR, password from
 * ACADEMORIX_DEMO_PASSWORD (apps/e2e/src/__tests__/preview/support/env.ts). Run: `pnpm e2e:preview`.
 */
const previewProjects: Project[] = [
  {
    name: "preview",
    testDir: "./src/__tests__/preview",
    timeout: 120_000,
    retries: CI ? 1 : 0,
    use: { baseURL: PREVIEW_API_URL, trace: "off", screenshot: "off" },
  },
];

/** The polish screenshots (ACA-514) exist only when asked for (E2E_ONLY=screens); they start the console. */
const screenProjects: Project[] = [
  {
    name: "screens",
    testDir: "./src/__tests__/screens",
    timeout: 120_000,
    retries: 0,
    use: {
      ...devices["Desktop Chrome"],
      baseURL: CONSOLE_URL,
      viewport: { width: 1440, height: 900 },
      trace: "off",
    },
  },
];

/**
 * The Academy-sites widget check exists only when asked for (E2E_ONLY=sites): the spec starts its own tiny
 * static servers (the academy site's loader and frame, two customer websites) and needs no webServer.
 * Run: E2E_ONLY=sites pnpm --filter @academorix/e2e exec playwright test --project=sites
 */
const sitesProjects: Project[] = [
  {
    name: "sites",
    testDir: "./src/__tests__/sites",
    use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
  },
];

/** The smoke projects exist only when asked for (E2E_ONLY=smoke): deployed staging/prod, no servers started. */
const smokeProjects: Project[] = [
  {
    name: "smoke-setup",
    testDir: "./src/__tests__/smoke",
    testMatch: /auth\.setup\.ts/,
    use: { ...devices["Desktop Chrome"], baseURL: process.env.SMOKE_CONSOLE_URL },
  },
  {
    name: "smoke",
    testDir: "./src/__tests__/smoke",
    testIgnore: /auth\.setup\.ts/,
    dependencies: ["smoke-setup"],
    retries: 1,
    use: { ...devices["Desktop Chrome"], baseURL: process.env.SMOKE_CONSOLE_URL },
  },
  {
    // The launch journeys again at phone width (row 1.4).
    name: "smoke-phone",
    testDir: "./src/__tests__/smoke",
    testMatch: /journeys\.test\.ts/,
    dependencies: ["smoke-setup"],
    retries: 1,
    use: {
      ...devices["Desktop Chrome"],
      baseURL: process.env.SMOKE_CONSOLE_URL,
      viewport: { width: 375, height: 812 },
      hasTouch: true,
    },
  },
];

export default defineConfig({
  testDir: "./src/__tests__",
  // The Stackra test standard: every test is a *.test.ts inside __tests__ (no *.spec files). A project with
  // its own testMatch (the *.setup.ts projects, the single-file ones) overrides this.
  testMatch: /\.test\.ts$/,
  outputDir: "test-results",
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 2 : 0,
  workers: CI ? 2 : 4,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter:
    only === "api"
      ? [
          [CI ? "github" : "list"],
          ["json", { outputFile: "test-results/results.json" }],
          ["./src/__tests__/api/support/findings-reporter.ts"],
        ]
      : CI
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
    ...(only === "api" ? apiProjects : []),
    // axe over the public console routes (apps/e2e/src/__tests__/a11y) — blocking, run by cap-a11y-strict.
    {
      name: "a11y",
      testDir: "./src/__tests__/a11y",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: CONSOLE_URL,
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "a11y-rtl",
      testDir: "./src/__tests__/a11y",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: CONSOLE_URL,
        viewport: { width: 1440, height: 900 },
        locale: "ar",
        storageState: arabicStorage,
      },
    },
    // The console against a mocked API and chat socket (apps/e2e/src/__tests__/console-mocked): no backend. The
    // Assistant renders HeroUI Pro's AI components and streams a scripted answer (ACA-1995, ACA-2379).
    {
      name: "console-mocked",
      testDir: "./src/__tests__/console-mocked",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: CONSOLE_URL,
        viewport: { width: 1440, height: 900 },
      },
    },
    ...(only === "mobile-contract" ? mobileContractProjects : []),
    ...(only === "smoke" ? smokeProjects : []),
    ...(only === "screens" ? screenProjects : []),
    ...(only === "preview" ? previewProjects : []),
    ...(only === "sites" ? sitesProjects : []),
    ...(only === "journeys" ? journeyProjects : []),
    ...(only === "oversight" ? oversightProjects : []),
    ...(only === "pilot" ? pilotProjects : []),
    {
      name: "console-setup",
      testDir: "./src/__tests__/console",
      testMatch: /auth\.setup\.ts/,
      use: { ...devices["Desktop Chrome"], baseURL: CONSOLE_URL },
    },
    {
      name: "console",
      testDir: "./src/__tests__/console",
      testIgnore: /mobile-smoke\.test\.ts/,
      dependencies: ["console-setup"],
      use: {
        ...devices["Desktop Chrome"],
        baseURL: CONSOLE_URL,
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "console-firefox",
      testDir: "./src/__tests__/console",
      testIgnore: /mobile-smoke\.test\.ts/,
      dependencies: ["console-setup"],
      use: {
        ...devices["Desktop Firefox"],
        baseURL: CONSOLE_URL,
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "console-webkit",
      testDir: "./src/__tests__/console",
      testIgnore: /mobile-smoke\.test\.ts/,
      dependencies: ["console-setup"],
      use: {
        ...devices["Desktop Safari"],
        baseURL: CONSOLE_URL,
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "console-mobile",
      testDir: "./src/__tests__/console",
      testMatch: /mobile-smoke\.test\.ts/,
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
      testDir: "./src/__tests__/landing",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: LANDING_URL,
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "landing-firefox",
      testDir: "./src/__tests__/landing",
      use: {
        ...devices["Desktop Firefox"],
        baseURL: LANDING_URL,
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "landing-webkit",
      testDir: "./src/__tests__/landing",
      use: {
        ...devices["Desktop Safari"],
        baseURL: LANDING_URL,
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "landing-mobile",
      testDir: "./src/__tests__/landing",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: LANDING_URL,
        viewport: { width: 375, height: 812 },
        hasTouch: true,
      },
    },
  ],
  webServer:
    only === "journeys" ||
    only === "api" ||
    only === "smoke" ||
    only === "mobile-contract" ||
    only === "preview" ||
    only === "sites"
      ? []
      : only === "oversight"
        ? [oversightServer]
        : only === "console" || only === "pilot" || only === "screens" || a11yOnly
          ? [consoleServer]
          : only === "landing"
            ? [landingServer]
            : [consoleServer, landingServer],
});
