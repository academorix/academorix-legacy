// Prints a Tauri config overlay (`tauri build --config "$(node scripts/tauri-config.mjs)"`) whose CSP
// allows only this build's API origin, taken from VITE_API_URL — nothing is hard-coded per environment.
// DESKTOP_IMG_HOSTS names the picture hosts (see `buildCsp`).
import { pathToFileURL } from "node:url";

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
 * The app's CSP. `connect-src` is the build's API only. `img-src` is the app, inline data,
 * blobs, the API and the hosts `imgHosts` names: never "any https", which would let a page
 * script send a value out in an image address. With no list the old "any https" stays (and
 * `overlay` says so on stderr), so a build is never left without its pictures by a missing
 * variable; a release sets the list.
 */
export function buildCsp(apiUrl, imgHosts) {
  const raw = (apiUrl ?? "").trim();
  if (!raw) throw new Error("VITE_API_URL is required to build the desktop CSP.");
  const u = new URL(raw); // throws on a malformed origin
  if (u.protocol !== "https:" && u.hostname !== "localhost")
    throw new Error(`VITE_API_URL must be https (got ${u.origin}).`);
  const ws = u.origin.replace(/^http/, "ws");
  const hosts = imageHosts(imgHosts);
  const images = hosts.length ? [u.origin, ...hosts].join(" ") : "https:";
  return [
    "default-src 'self'",
    `connect-src 'self' ${u.origin} ${ws}`,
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
    app: { security: { csp: buildCsp(env.VITE_API_URL, env.DESKTOP_IMG_HOSTS) } },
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
