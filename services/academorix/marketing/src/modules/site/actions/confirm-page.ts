/*
 * The double opt-in confirmation page (`GET|POST /marketing/confirm/:token`, imports.ts): its
 * response headers and its HTML, as a pure module with no imports so the capability-URL check
 * (packages/academorix/cli/__tests__/ci/capability-urls.test.mjs) loads it under plain node.
 *
 * ACA-2952 (CTO ruling 1 Dec): the confirm link is a CAPABILITY URL that stays in the path. It must
 * be unguessable, expiring and revocable (imports.ts), and every answer is served with
 * `Referrer-Policy: no-referrer` (the page's own form POST and any click away never carry the
 * token) and noindex (`X-Robots-Tag` and the robots meta), never cached.
 */

/** The headers of every answer of the confirmation page, whatever its status. */
export const CONFIRM_PAGE_HEADERS: Readonly<Record<string, string>> = {
  "cache-control": "no-store",
  "content-type": "text/html; charset=utf-8",
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex, nofollow",
};

/**
 * The page: a title, one line and an optional form. The text is ours (never the person's data);
 * the head says noindex and no Referer again for a client that ignores the headers.
 */
export function confirmPage(title: string, body: string, form: string | null): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer"><title>${title}</title>
<style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;color:#1f2328;background:#fff}
@media (prefers-color-scheme:dark){body{color:#e6edf3;background:#0d1117}}
button{font:inherit;padding:.6rem 1.2rem;border-radius:.5rem;border:1px solid currentColor;background:transparent;color:inherit;cursor:pointer}</style>
</head><body><h1>${title}</h1><p>${body}</p>${form ?? ""}</body></html>`;
}
