// Academorix file contract:
// Purpose: reads and checks the build facts (dist/app-env.json) and derives the app's identity from the channel.
// Boundary: pure; no file or process access (main.ts reads the file, scripts/write-app-env.mjs writes it).
// Runtime: Electron main process and Node (the build script, the tests).
// Governing contract: apps/desktop/README.md ("Build facts", "Channels"); plan §1.4 (ids and schemes per channel).

import { PRODUCTION_SCHEME, STAGING_SCHEME } from "../constants/origin.constant.ts";
import type { AppEnv, AppEnvName, AppIdentity } from "../types/app-env.type.ts";

const ENVS: readonly AppEnvName[] = ["development", "staging", "production"];
const isEnv = (v: unknown): v is AppEnvName => typeof v === "string" && ENVS.some((e) => e === v);

/**
 * The channel's identity. Production takes the Tauri app's id and scheme only at cutover (plan R5),
 * so the keychain entry and the deep links carry over; staging and local builds are the
 * verification app, installed beside the Tauri production app.
 */
export function appIdentity(env: AppEnvName): AppIdentity {
  if (env === "production")
    return {
      appId: "app.academorix.console",
      scheme: PRODUCTION_SCHEME,
      productName: "Academorix",
    };
  return {
    appId: "app.academorix.desktop.staging",
    scheme: STAGING_SCHEME,
    productName: "Academorix Staging",
  };
}

/** An http(s) origin the app may talk to: https, or http on localhost in a local build. */
function apiOrigin(raw: unknown, env: AppEnvName): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
  if (u.protocol === "https:") return u.origin;
  if (u.protocol === "http:" && local && env === "development") return u.origin;
  return null;
}

function httpsOrigin(raw: string): string | null {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && u.origin === raw.replace(/\/$/, "") ? u.origin : null;
  } catch {
    return null;
  }
}

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const APEX = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;

/** The checked build facts, or why they can't be used (the app then refuses to start). */
export function parseAppEnv(
  raw: unknown,
): { ok: true; value: AppEnv } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null) return { ok: false, error: "not an object" };
  const env: unknown = Reflect.get(raw, "env");
  if (!isEnv(env)) return { ok: false, error: "env" };
  const apiUrl = apiOrigin(Reflect.get(raw, "apiUrl"), env);
  if (!apiUrl) return { ok: false, error: "apiUrl" };
  const hostsRaw: unknown = Reflect.get(raw, "imgHosts");
  if (!Array.isArray(hostsRaw)) return { ok: false, error: "imgHosts" };
  const imgHosts: string[] = [];
  for (const h of hostsRaw) {
    const origin = typeof h === "string" ? httpsOrigin(h) : null;
    if (!origin) return { ok: false, error: "imgHosts" };
    imgHosts.push(origin);
  }
  const apexRaw: unknown = Reflect.get(raw, "consoleApex");
  let consoleApex: string | null = null;
  if (apexRaw !== null && apexRaw !== undefined) {
    if (typeof apexRaw !== "string" || !APEX.test(apexRaw))
      return { ok: false, error: "consoleApex" };
    consoleApex = apexRaw;
  }
  const version: unknown = Reflect.get(raw, "version");
  if (typeof version !== "string" || !SEMVER.test(version)) return { ok: false, error: "version" };
  return { ok: true, value: { env, apiUrl, imgHosts, consoleApex, version } };
}

/**
 * The build facts from a build's environment (the same variables the console build reads).
 * A production build is refused until the cutover is approved (plan R5, after ACA-761): it would
 * take the Tauri app's identity.
 */
export function appEnvFromProcess(
  vars: Readonly<Record<string, string | undefined>>,
  version: string,
): { ok: true; value: AppEnv } | { ok: false; error: string } {
  const name = (vars.VITE_APP_ENV ?? "").trim();
  const env: AppEnvName = name === "production" || name === "staging" ? name : "development";
  if (env === "production" && (vars.ACADEMORIX_DESKTOP_CUTOVER ?? "").trim() !== "approved")
    return {
      ok: false,
      error:
        "a production Electron build waits for the cutover (ACADEMORIX_DESKTOP_CUTOVER=approved, plan R5)",
    };
  const imgHosts = (vars.DESKTOP_IMG_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean);
  const apex = (vars.VITE_CONSOLE_APEX ?? "").trim().toLowerCase();
  return parseAppEnv({
    env,
    apiUrl: vars.VITE_API_URL ?? "",
    imgHosts,
    consoleApex: apex || null,
    version,
  });
}
