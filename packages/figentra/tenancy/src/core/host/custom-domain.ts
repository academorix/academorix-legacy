import { PLATFORM_SUFFIXES } from "@academorix/domain";

/*
 * Which hosts are an academy's own custom domain (ADR 0014 §4), for the pages of every product app (ACA-2653 R2).
 * A custom host cannot share the academorix.com session cookie, so a page on one calls the API on its own origin
 * (`/api`, which the Worker proxies with that host's session). The platform list is the ONE in `@academorix/domain`
 * (platform-hosts.ts, ACA-3137 FLAG 9); the console Worker keeps its own copy (a Worker bundle cannot import a
 * workspace package) and a console test fails if the two lists differ.
 */

/** Hosts that are ours (or local), never an academy's custom domain (`@academorix/domain` platform-hosts.ts). */
export { PLATFORM_SUFFIXES };

/** Whether `host` (no port) is an academy's custom domain rather than one of ours. */
export function isCustomHost(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (!h.includes(".") || /^[\d.]+$/.test(h) || h.startsWith("[")) return false;
  return !PLATFORM_SUFFIXES.some((s) => h === s || h.endsWith(`.${s}`));
}

/**
 * The page's host when it is a custom domain (the server checks it is verified), else null. `apex` is the base
 * domain this build is configured with (`VITE_CONSOLE_APEX`): it is ours too.
 */
export function customDomainFromHost(host: string, apex: string): string | null {
  const h = host.toLowerCase().replace(/:\d+$/, "");
  if (!isCustomHost(h)) return null;
  return apex && (h === apex || h.endsWith(`.${apex}`)) ? null : h;
}
