// Academorix file contract:
// Purpose: the Content Security Policy main sets on every page it serves (app://console) and on every document response.
// Boundary: pure; the same directives as the Tauri build (apps/academorix/console/scripts/tauri-config.mjs) plus the locks a header can carry.
// Runtime: Electron main process.
// Governing contract: ADR 0251 (CSP from main, no unsafe-eval); apps/desktop/README.md ("Hardening").

import type { AppEnv } from "../types/app-env.type.ts";

/**
 * `connect-src` is the build's API (and its WebSocket twin) only. `img-src` is the app, inline
 * data, blobs, the API and the listed hosts; with no list any https host, as the Tauri build
 * (the build script says so). Styles keep 'unsafe-inline' as Tauri does until the CSP spike
 * (plan R0) proves HeroUI can do without; scripts never get 'unsafe-inline' or 'unsafe-eval'.
 */
export function buildCsp(env: Pick<AppEnv, "apiUrl" | "imgHosts">): string {
  const api = new URL(env.apiUrl).origin;
  const ws = api.replace(/^http/, "ws");
  const images = env.imgHosts.length ? [api, ...env.imgHosts].join(" ") : "https:";
  return [
    "default-src 'self'",
    "script-src 'self'",
    `connect-src 'self' ${api} ${ws}`,
    `img-src 'self' data: blob: ${images}`,
    "font-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}
