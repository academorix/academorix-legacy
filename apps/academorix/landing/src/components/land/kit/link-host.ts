/**
 * `isExternal` with this deployment's own hosts (the defaults and the host of
 * `NEXT_PUBLIC_SITE_URL`). Not a client module on purpose: server components (`More`, `Cta`) call
 * it too. The rule itself, and its test, are in ./link-url.
 */
import { SITE_URL } from "@/src/functions/marketing/site.function";

import { OWN_HOSTS, isExternal as isExternalIn } from "./link-url";

/** The site's own hosts. */
export const OWN: readonly string[] = (() => {
  try {
    return [...OWN_HOSTS, new URL(SITE_URL).host.toLowerCase()];
  } catch {
    return OWN_HOSTS;
  }
})();

/** True when `href` leaves the site: it opens in a new tab and carries the external mark. */
export function isExternal(href: string): boolean {
  return isExternalIn(href, OWN);
}
