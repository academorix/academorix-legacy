#!/usr/bin/env node
/*
 * The desktop shell's per-build configuration (backlog 3D.5, spec 059 R9). Nothing here is a
 * constant per environment: the API origin, workspace apex, Sentry / PostHog hosts and the
 * updater come from the build env, and `tauri.conf.json` keeps only static values.
 *
 *   node scripts/desktop-config.mjs <staging|production>
 *       writes src-tauri/tauri.conf.generated.json (git-ignored) and prints its path;
 *       `tauri build --config <that path>` merges it over tauri.conf.json.
 *
 * Environment (all public build config — never a secret; the updater PUBLIC key is not one):
 *   VITE_API_URL              required: the API origin of this channel (https)
 *   VITE_CONSOLE_APEX         optional: workspace apex (`console.example.com`); defaults per channel
 *                             (src/lib/console-hosts.ts) — set it once the 3.14 domain choice is made
 *   VITE_SENTRY_DSN           optional: its ingest origin joins connect-src
 *   VITE_POSTHOG_KEY / _HOST  optional: when a key is set, the PostHog host joins connect-src
 *   DESKTOP_CONNECT_ORIGINS   optional: extra https origins the webview may call (comma or space
 *                             separated), e.g. the object-storage origin of signed upload URLs;
 *                             `*`, http:, paths and bare wildcards are refused
 *   DESKTOP_UPDATER_ENDPOINT  optional (with the next): updater manifest URL
 *   DESKTOP_UPDATER_PUBKEY    optional (with the previous): updater public key (3D.11 makes the pair)
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { resolveConsoleApex } from "../src/lib/console-hosts.ts";

export const CHANNELS = ["staging", "production"];

/** Same default as `posthogWebAdapter` (packages/figentra/analytics/src/adapters/posthog-web.ts). */
export const DEFAULT_POSTHOG_HOST = "https://eu.i.posthog.com";

/**
 * The console's fixed third-party map provider (CARTO vector styles, `MAP_STYLES` in
 * src/components/dashboard/map/venue-map.tsx): style, sprites, glyphs and tiles load over fetch.
 */
export const MAP_ORIGINS = ["https://basemaps.cartocdn.com", "https://*.basemaps.cartocdn.com"];

const HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** `production` / `prod` / `staging` / `stage` → the channel name; anything else throws. */
export function normaliseChannel(raw) {
  const v = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (v === "production" || v === "prod") return "production";
  if (v === "staging" || v === "stage") return "staging";
  throw new Error(`Desktop channel must be one of ${CHANNELS.join(" | ")} (got "${raw ?? ""}").`);
}

function isLocalHost(hostname) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

/** The origin of the API of this channel. https only; a staging / production build is never local. */
export function apiOrigin(raw) {
  const v = String(raw ?? "").trim();
  if (!v) throw new Error("VITE_API_URL is required to build the desktop CSP.");
  const u = new URL(v); // throws on a malformed URL
  if (u.protocol !== "https:") throw new Error(`VITE_API_URL must be https (got ${u.origin}).`);
  if (isLocalHost(u.hostname))
    throw new Error(`VITE_API_URL must not be a local address (got ${u.origin}).`);
  return u.origin;
}

/** The ingest origin of a Sentry DSN (`https://<key>@o1.ingest.sentry.io/2` → `https://o1.ingest.sentry.io`). */
export function sentryOrigin(dsn) {
  const v = String(dsn ?? "").trim();
  if (!v) return null;
  const u = new URL(v);
  if (u.protocol !== "https:") throw new Error("VITE_SENTRY_DSN must be an https DSN.");
  return u.origin;
}

/** The PostHog host the web client posts to, or null when this build has no PostHog key. */
export function posthogOrigin(key, host) {
  if (!String(key ?? "").trim()) return null;
  const u = new URL(String(host ?? "").trim() || DEFAULT_POSTHOG_HOST);
  if (u.protocol !== "https:") throw new Error("VITE_POSTHOG_HOST must be https.");
  return u.origin;
}

/**
 * Extra connect-src origins from `DESKTOP_CONNECT_ORIGINS`: `https://host[:port]` or
 * `https://*.host` (one leading wildcard label, never the whole host). Anything else throws.
 */
export function extraOrigins(raw) {
  const out = [];
  for (const item of String(raw ?? "")
    .split(/[\s,]+/)
    .filter(Boolean)) {
    const m = /^https:\/\/(\*\.)?([a-z0-9.-]+)(:\d{1,5})?\/?$/i.exec(item);
    const labels = m?.[2].toLowerCase().split(".");
    if (!m || labels.length < 2 || !labels.every((l) => HOST_LABEL.test(l)))
      throw new Error(
        `DESKTOP_CONNECT_ORIGINS: "${item}" is not an https origin (no *, http:, path or bare wildcard).`,
      );
    out.push(`https://${m[1] ?? ""}${m[2].toLowerCase()}${m[3] ?? ""}`);
  }
  return out;
}

/** The webview's Content-Security-Policy for one build. No `unsafe-eval`, no wildcard source. */
export function buildCsp({ api, sentry = null, posthog = null, extra = [] }) {
  if (!api) throw new Error("buildCsp needs the API origin.");
  const ws = api.replace(/^https:/, "wss:");
  const connect = [
    ...new Set(["'self'", api, ws, sentry, posthog, ...MAP_ORIGINS, ...extra].filter(Boolean)),
  ];
  return [
    "default-src 'self'",
    "script-src 'self'",
    `connect-src ${connect.join(" ")}`,
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

/**
 * The generated Tauri config for `channel` from `env`. The channels install side by side
 * (distinct identifier + product name). `apex` is what the webview bundle is built with
 * (`VITE_CONSOLE_APEX`), so workspace links in the shell and the web console agree.
 */
export function desktopConfig(channelRaw, env = process.env) {
  const channel = normaliseChannel(channelRaw);
  const api = apiOrigin(env.VITE_API_URL);
  const apex = resolveConsoleApex(channel, env.VITE_CONSOLE_APEX);
  const csp = buildCsp({
    api,
    sentry: sentryOrigin(env.VITE_SENTRY_DSN),
    posthog: posthogOrigin(env.VITE_POSTHOG_KEY, env.VITE_POSTHOG_HOST),
    extra: extraOrigins(env.DESKTOP_CONNECT_ORIGINS),
  });

  const endpoint = (env.DESKTOP_UPDATER_ENDPOINT ?? "").trim();
  const pubkey = (env.DESKTOP_UPDATER_PUBKEY ?? "").trim();
  if (Boolean(endpoint) !== Boolean(pubkey))
    throw new Error(
      "Set DESKTOP_UPDATER_ENDPOINT and DESKTOP_UPDATER_PUBKEY together, or neither.",
    );
  if (endpoint && new URL(endpoint.replaceAll("{{", "").replaceAll("}}", "")).protocol !== "https:")
    throw new Error("DESKTOP_UPDATER_ENDPOINT must be https.");

  const staging = channel === "staging";
  const config = {
    productName: staging ? "Academorix Console Staging" : "Academorix Console",
    identifier: staging ? "app.academorix.console.staging" : "app.academorix.console",
    app: { security: { csp } },
    ...(endpoint ? { plugins: { updater: { endpoints: [endpoint], pubkey } } } : {}),
  };
  return { channel, apex, api, config };
}

const here = dirname(fileURLToPath(import.meta.url));
export const GENERATED_PATH = join(here, "..", "src-tauri", "tauri.conf.generated.json");

/** Writes the generated config and returns the path. */
export function writeDesktopConfig(channel, env = process.env) {
  const out = desktopConfig(channel, env);
  mkdirSync(dirname(GENERATED_PATH), { recursive: true });
  writeFileSync(GENERATED_PATH, `${JSON.stringify(out.config, null, 2)}\n`);
  return { ...out, path: GENERATED_PATH };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    process.stdout.write(`${writeDesktopConfig(process.argv[2]).path}\n`);
  } catch (e) {
    process.stderr.write(`desktop-config: ${e instanceof Error ? e.message : String(e)}\n`);
    process.exit(1);
  }
}
