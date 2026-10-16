#!/usr/bin/env node
/*
 * The per-build Tauri configuration (docs/adr/0021, backlog 3D.5). `src-tauri/tauri.conf.json` holds
 * what never changes; what differs per build — the API origin the webview may talk to (CSP), the
 * app's name and identifier per channel, the version — comes from the build environment, never from
 * a file in the repo.
 *
 *   VITE_APP_ENV      production (default) | staging | development
 *   VITE_API_URL      the Encore API origin (required for staging / production)
 *   VITE_SENTRY_DSN   optional: its ingest origin joins connect-src
 *   VITE_POSTHOG_HOST optional: defaults to PostHog's regional ingest hosts
 *   APP_VERSION       the console release the app is built from (semver); default: tauri.conf's
 *   WINDOWS_SIGN_COMMAND  optional: the Windows code-signing command (`%1` = the file), e.g. Azure
 *                     Trusted Signing's CLI; its credentials come from the environment, never here
 *
 *   node scripts/desktop-config.mjs            print the JSON merge config
 *   node scripts/desktop-config.mjs --write    write src-tauri/tauri.generated.conf.json (git-ignored)
 *
 * `tauri build --config src-tauri/tauri.generated.conf.json` merges it over tauri.conf.json.
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const CHANNELS = {
  production: { productName: "Academorix Console", identifier: "app.academorix.console" },
  staging: {
    productName: "Academorix Console (Staging)",
    identifier: "app.academorix.console.staging",
  },
};

/** The origin of an http(s) URL, or null. */
export function originOf(raw) {
  try {
    const u = new URL(String(raw ?? "").trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
}

/** `https://x` → `wss://x`, `http://x` → `ws://x`. */
export function socketOrigin(origin) {
  return origin.replace(/^http/, "ws");
}

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

/**
 * @param {{ appEnv?: string, apiUrl?: string, sentryDsn?: string, posthogHost?: string, version?: string, windowsSignCommand?: string }} input
 * @returns the JSON merged over tauri.conf.json
 */
export function buildDesktopConfig(input = {}) {
  const appEnv = (input.appEnv ?? "production").trim().toLowerCase();
  const channel = ["staging", "stage"].includes(appEnv)
    ? "staging"
    : ["production", "prod"].includes(appEnv)
      ? "production"
      : null;
  if (!channel)
    throw new Error(`VITE_APP_ENV=${appEnv}: a desktop build is staging or production.`);
  const api = originOf(input.apiUrl);
  if (!api)
    throw new Error(`VITE_API_URL is required for a ${channel} desktop build (an http(s) origin).`);
  if (channel === "production" && !api.startsWith("https://"))
    throw new Error("A production desktop build talks to an https API.");
  if (input.version && !SEMVER.test(input.version))
    throw new Error(`APP_VERSION "${input.version}" is not a semver version.`);

  const connect = new Set(["'self'", "ipc:", "http://ipc.localhost", api, socketOrigin(api)]);
  const sentry = originOf(input.sentryDsn?.replace(/^(https?:\/\/)[^@/]*@/, "$1"));
  if (sentry) connect.add(sentry);
  connect.add(originOf(input.posthogHost) ?? "https://*.i.posthog.com");

  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src ${[...connect].join(" ")}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");

  return {
    ...CHANNELS[channel],
    ...(input.version ? { version: input.version } : {}),
    app: { security: { csp } },
    bundle: {
      createUpdaterArtifacts: true,
      ...(input.windowsSignCommand?.trim()
        ? { windows: { signCommand: input.windowsSignCommand.trim() } }
        : {}),
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = process.env;
  try {
    const config = buildDesktopConfig({
      appEnv: env.VITE_APP_ENV,
      apiUrl: env.VITE_API_URL,
      sentryDsn: env.VITE_SENTRY_DSN,
      posthogHost: env.VITE_POSTHOG_HOST,
      version: env.APP_VERSION,
      windowsSignCommand: env.WINDOWS_SIGN_COMMAND,
    });
    const json = `${JSON.stringify(config, null, 2)}\n`;
    if (process.argv.includes("--write"))
      writeFileSync(new URL("../src-tauri/tauri.generated.conf.json", import.meta.url), json);
    else process.stdout.write(json);
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
