/** Plain-text bodies for `/.well-known/security.txt` (RFC 9116) and `/humans.txt`. */

const DAY_MS = 86_400_000;

/**
 * RFC 9116 security.txt. Contact points at the trust center's responsible-disclosure section
 * (an https Contact is allowed) until a dedicated security mailbox is published there.
 * Expires is rolled forward from `now`, well inside the RFC's one-year ceiling.
 */
export function securityTxt(site: string, now: Date): string {
  const expires = new Date(now.getTime() + 180 * DAY_MS);
  expires.setUTCHours(0, 0, 0, 0);
  return [
    `Contact: ${site}/trust#disclosure`,
    `Expires: ${expires.toISOString()}`,
    `Policy: ${site}/trust#disclosure`,
    "Preferred-Languages: en, ar, ru",
    `Canonical: ${site}/.well-known/security.txt`,
    "",
  ].join("\n");
}

/** humanstxt.org — who builds the site; no personal names or addresses. */
export function humansTxt(site: string, statusUrl: string): string {
  return [
    "/* TEAM */",
    "Built by: the Academorix team",
    `Contact: ${site}/contact`,
    "",
    "/* SITE */",
    "Languages: English, Arabic, Russian",
    "Components: Next.js, React, HeroUI, Tailwind CSS",
    `Security: ${site}/.well-known/security.txt`,
    `Status: ${statusUrl}`,
    "",
  ].join("\n");
}
