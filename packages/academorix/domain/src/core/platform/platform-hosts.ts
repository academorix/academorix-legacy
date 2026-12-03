/*
 * Our own domains: the ONE list of the hosts that are Academorix itself (ACA-3137 FLAG 9, CTO 3 Dec).
 * A host equal to or under one of them is never an academy's own (custom) domain, never an allowed
 * site of an academy's widget key, and never a host an academy image may point at.
 *
 *   academorix.com     production: landing, console., auth., api., ops., `<slug>.` workspace hosts
 *   academorix.app     the former console family (`*.academorix.app`) and the calendar feeds host
 *   academorix.dev     reserved for development hosts
 *   academorix.online  staging-aws's platform domain (console., auth., api., `<slug>.`) and its
 *                      academy websites (`<slug>.sites.academorix.online`)
 *   academorix.site    production academy websites (`<slug>.academorix.site`, ADR-0021 §4)
 *
 * `PLATFORM_SUFFIXES` adds the two suffixes that are never an academy's domain although they are not
 * ours alone: `workers.dev` (dev and preview Workers) and `localhost`.
 *
 * Who reads it: @academorix/tenancy `custom-domain.ts` (every product app's pages), tenancy's
 * `normaliseHostname` (services/platform/tenancy domains.action.ts), the sites Worker's image check
 * (apps/sites/sites site-url.function.ts) and the widget keys' allowed sites (site-widget-keys.ts).
 * Two Workers keep a copy because their bundles import no workspace package: the edge
 * (workers/platform/edge table.function.ts, plus its runway.yaml `platformSuffixes`) and the console
 * Worker (apps/academorix/console/src/worker/custom-host.ts); a test beside each fails when the copy
 * differs from this list. Add a domain here first, then to those copies.
 */

/** The registrable domains Academorix owns. */
export const PLATFORM_DOMAINS: readonly string[] = [
  "academorix.com",
  "academorix.app",
  "academorix.dev",
  "academorix.online",
  "academorix.site",
];

/** Hosts that are ours (or local): never an academy's custom domain. */
export const PLATFORM_SUFFIXES: readonly string[] = [
  ...PLATFORM_DOMAINS,
  "workers.dev",
  "localhost",
];

/** `host` lower-cased, without a port or a trailing dot. */
const bare = (host: string): string =>
  host.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.+$/, "");

/** True when `host` is under one of `suffixes` (equal to it, or one or more labels below it). */
export function isUnderSuffix(host: string, suffixes: readonly string[]): boolean {
  const h = bare(host);
  return !!h && suffixes.some((s) => h === s || h.endsWith(`.${s}`));
}

/** True when `host` is one of ours or local (`PLATFORM_SUFFIXES`): never an academy's own domain. */
export const isPlatformHost = (host: string): boolean => isUnderSuffix(host, PLATFORM_SUFFIXES);
