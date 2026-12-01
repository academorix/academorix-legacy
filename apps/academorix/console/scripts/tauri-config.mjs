// Prints a Tauri config overlay (`tauri build --config "$(node scripts/tauri-config.mjs)"`) whose CSP
// allows only this build's API origin, taken from VITE_API_URL — nothing is hard-coded per environment.
// DESKTOP_IMG_HOSTS names the picture hosts (see `buildCsp`); VITE_POSTHOG_KEY / VITE_POSTHOG_HOST
// add PostHog's two origins (see `posthogSources`).
import { pathToFileURL } from "node:url";

import { POSTHOG_DEFAULT_HOST, posthogEndpoints } from "../src/functions/posthog-sdk.ts";

/**
 * The image sources a list names (`DESKTOP_IMG_HOSTS`: https origins separated by spaces or
 * commas, a leading `*.` label allowed): the hosts the console's pictures come from besides the
 * API (the academies' logos and the signed file links of the object storage). Anything that is
 * not a bare https origin is an error, so a typo can't widen the policy.
 */
export function imageHosts(list) {
  return (list ?? "")
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((host) => {
      if (
        !/^https:\/\/(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(
          host,
        )
      )
        throw new Error(`DESKTOP_IMG_HOSTS: "${host}" is not an https origin.`);
      return host;
    });
}

/**
 * PostHog's origins for a build that has a PostHog key (ACA-2643), else null: the ingestion
 * origin and the asset host the pinned SDK build and the remote config come from
 * (`src/lib/posthog-sdk.ts`). The SDK itself loads only after the member allows analytics; the
 * CSP only lets it. A host that is not a plain https address is an error, so a typo can't widen
 * the policy.
 */
export function posthogSources(key, host) {
  if (!(key ?? "").trim()) return null;
  const raw = (host ?? "").trim() || POSTHOG_DEFAULT_HOST;
  const endpoints = posthogEndpoints(raw);
  if (!endpoints) throw new Error(`VITE_POSTHOG_HOST: "${raw}" is not an https address.`);
  return { api: endpoints.api, assets: endpoints.assets };
}

/**
 * The app's CSP. `connect-src` is the build's API, plus PostHog's two origins when the build has
 * a PostHog key (`posthog`, from `posthogSources`); then `script-src` names the app and PostHog's
 * asset host only, for the one integrity-checked SDK file. `img-src` is the app, inline data,
 * blobs, the API and the hosts `imgHosts` names: never "any https", which would let a page
 * script send a value out in an image address. With no list the old "any https" stays (and
 * `overlay` says so on stderr), so a build is never left without its pictures by a missing
 * variable; a release sets the list.
 */
export function buildCsp(apiUrl, imgHosts, posthog = null) {
  const raw = (apiUrl ?? "").trim();
  if (!raw) throw new Error("VITE_API_URL is required to build the desktop CSP.");
  const u = new URL(raw); // throws on a malformed origin
  if (u.protocol !== "https:" && u.hostname !== "localhost")
    throw new Error(`VITE_API_URL must be https (got ${u.origin}).`);
  const ws = u.origin.replace(/^http/, "ws");
  const hosts = imageHosts(imgHosts);
  const images = hosts.length ? [u.origin, ...hosts].join(" ") : "https:";
  const connect = [
    ...new Set(["'self'", u.origin, ws, ...(posthog ? [posthog.api, posthog.assets] : [])]),
  ];
  return [
    "default-src 'self'",
    ...(posthog ? [`script-src 'self' ${posthog.assets}`] : []),
    `connect-src ${connect.join(" ")}`,
    `img-src 'self' data: blob: ${images}`,
    "font-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
  ].join("; ");
}

/**
 * A signing identity for a LOCAL test build on this Mac (`ACADEMORIX_LOCAL_SIGN_IDENTITY`, for
 * example an "Apple Development: …" identity from the keychain), so macOS treats the build as a
 * real app: the notification prompt, the login item. Never for distribution, and never applied
 * to a production build: production is signed with Developer ID by the release workflow only.
 */
export function localSigning(env) {
  const identity = (env.ACADEMORIX_LOCAL_SIGN_IDENTITY ?? "").trim();
  if (!identity || env.VITE_APP_ENV === "production") return null;
  return { bundle: { macOS: { signingIdentity: identity } } };
}

export function overlay(env) {
  return {
    app: {
      security: {
        csp: buildCsp(
          env.VITE_API_URL,
          env.DESKTOP_IMG_HOSTS,
          posthogSources(env.VITE_POSTHOG_KEY, env.VITE_POSTHOG_HOST),
        ),
      },
    },
    ...localSigning(env),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  if (!imageHosts(process.env.DESKTOP_IMG_HOSTS).length)
    process.stderr.write(
      "tauri-config: DESKTOP_IMG_HOSTS is not set, so img-src allows any https host. " +
        "Set it to the hosts the console's pictures come from.\n",
    );
  process.stdout.write(JSON.stringify(overlay(process.env)));
}
