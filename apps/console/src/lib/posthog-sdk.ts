/*
 * PostHog's browser SDK for the console (console bundle diet cut 5, ACA-2643). The console
 * bundles no PostHog code. Once a member allows analytics, and never before, the adapter adds
 * one <script> for PostHog's own self-contained build (`array.full.no-external.js`: recorder
 * included, loads no further script), pinned to the posthog-js version of the lockfile, from
 * PostHog's asset host for the project's region, and checked by its SHA-384 (Subresource
 * Integrity): a changed file is refused by the browser and analytics stays off.
 *
 * The hash is the npm tarball's file. PostHog's EU and US asset hosts serve the same bytes at the
 * versioned, immutable path (checked 28 Nov 2026). `scripts/no-posthog-in-bundle.test.mjs` fails
 * when the installed package, the catalog and this pin disagree, so a posthog-js bump updates the
 * pin in the same reviewed change. Plain data and pure functions: the desktop CSP
 * (`scripts/tauri-config.mjs`) reads the same origins.
 */

export const POSTHOG_SDK = {
  version: "1.450.0",
  file: "array.full.no-external.js",
  integrity: "sha384-7b+2SHNcWEs43+tvogoDBm00mEhBghh76cFa8pH0QH7PsWsG4O19vuI5EDUIXm7V",
} as const;

/** PostHog's EU cloud: the ingestion host when `VITE_POSTHOG_HOST` is not set. */
export const POSTHOG_DEFAULT_HOST = "https://eu.i.posthog.com";

export interface PostHogEndpoints {
  /** The ingestion origin (`api_host`). */
  api: string;
  /** The origin of PostHog's static files and remote config. */
  assets: string;
  /** The pinned SDK's address. */
  script: string;
}

/**
 * Where the console talks to PostHog, from its ingestion host. PostHog's cloud
 * (`eu.i.posthog.com`, `us.i.posthog.com`) serves its files from the region's `-assets` host; a
 * reverse proxy serves them itself under `/static/`. Null for anything that is not a plain https
 * address, so a typo turns PostHog off instead of pointing it somewhere else.
 */
export function posthogEndpoints(apiHost: string): PostHogEndpoints | null {
  if (!URL.canParse(apiHost)) return null;
  const url = new URL(apiHost);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash)
    return null;
  const region = /^(eu|us)\.i\.posthog\.com$/.exec(url.hostname)?.[1];
  const assets = region ? `https://${region}-assets.i.posthog.com` : url.origin;
  const base = region ? assets : `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  return {
    api: url.origin,
    assets,
    script: `${base}/static/${POSTHOG_SDK.version}/${POSTHOG_SDK.file}`,
  };
}
