/*
 * Web search domains (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 11). The operator's
 * `ai.webSearch.allowedDomains` flag is a comma list of public hostnames ("fifa.com, uefa.com").
 * The engine (services/platform/ai/src/modules/ai/actions/step.action.ts) passes the parsed list to the provider's web search
 * and web fetch tools as `allowed_domains`; the assistant reads the same list to know whether web
 * mode is available at all. Empty (or nothing valid) = web mode off, even with `ai.webSearch` on.
 *
 * Pure. A value that is not a plain public hostname (a scheme, a path, a port, an IP address,
 * localhost, a single label) is dropped, never "fixed".
 */

/** The most domains the operator's list may carry; the rest are ignored. */
export const WEB_DOMAINS_MAX = 20;

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/** Whether `host` is a plain public hostname: two or more labels, no IP, no localhost. */
export function isPublicHostname(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/\.$/, "");
  if (!h || h.length > 253 || IPV4.test(h) || h.includes(":")) return false;
  const labels = h.split(".");
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) return false;
  const tld = labels.at(-1)!;
  if (/^\d+$/.test(tld)) return false;
  return !["localhost", "local", "internal", "localdomain", "lan", "home", "corp", "test"].includes(
    tld,
  );
}

/** The operator's list, normalised: lower case, unique, valid hostnames only, at most 20. */
export function parseAllowedDomains(text: string | null | undefined): string[] {
  const out: string[] = [];
  for (const raw of (text ?? "").split(",")) {
    const h = raw.trim().toLowerCase().replace(/\.$/, "");
    if (!isPublicHostname(h) || out.includes(h)) continue;
    out.push(h);
    if (out.length >= WEB_DOMAINS_MAX) break;
  }
  return out;
}
