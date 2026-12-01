/**
 * @file short-link-forms.ts
 * @description Purpose: the URL forms and answers of notification short links under the CTO's
 * short-link policy (ACA-2952 trace leak f2): a PUBLIC code is a name and may ride the path; a SECURE
 * code is a capability and rides the fragment only. Boundary: pure (no Encore import), so plain
 * vitest runs its tests. Runtime: node. Governing contract: apps/academorix/docs/src/internal/standards/security.md.
 */
import { SECURE_SHORT_CODE_LENGTH, SECURE_SHORT_FRAGMENT_KEY } from "@academorix/domain";

import { legacyOpen } from "../../../../../service-kit/legacy-window";

/** The minimal response a resolution is written to (node's ServerResponse fits). */
export interface ResolutionResponse {
  statusCode: number;
  setHeader(name: string, value: string): unknown;
  end(body?: string): unknown;
}

export type Resolution = { status: 302; location: string } | { status: 404 | 410; location: null };

export const GONE_TEXT: Record<404 | 410, string> = {
  404: "This link doesn't exist.\nهذا الرابط غير موجود.\nЭта ссылка не существует.",
  410: "This link has expired.\nانتهت صلاحية هذا الرابط.\nСрок действия этой ссылки истёк.",
};

/**
 * Where a SECURE code is served (trace leak f2): the code in the FRAGMENT of the short-link origin
 * (`https://go.academorix.com/#c=<code>`; the console Worker sends `go.<apex>/` to `GET /go` and the
 * browser keeps the fragment), or of `GET /go` on the API host when there is no origin. The code
 * never rides a URL path, so it is never in a trace or a server log.
 */
export function secureShortUrl(
  c: { shortLinkOrigin: string; apiBaseUrl: string },
  code: string,
): string {
  const base = c.shortLinkOrigin
    ? `${c.shortLinkOrigin.replace(/\/$/, "")}/`
    : `${c.apiBaseUrl}/go`;
  return `${base}#${SECURE_SHORT_FRAGMENT_KEY}=${code}`;
}

/**
 * What `GET /go/:code` may do with a code at `now` (exported for tests). A PUBLIC code (10
 * characters) is a name: it resolves. A SECURE code (22 characters, its target holds a secret) is a
 * capability and never rides the path any more (trace leak f2): it resolves here only inside its
 * legacy window (links sent in messages before the fragment form; lib/legacy-window.ts
 * `secureShortLink`, 2026-12-31), and is "not found" after.
 */
export const pathServesCode = (code: string, now: Date): boolean =>
  code.length !== SECURE_SHORT_CODE_LENGTH || legacyOpen("secureShortLink", now);

/** Writes a resolution: a bare 302 (no body, no cookie) or the gone text. */
export function writeResolution(resp: ResolutionResponse, r: Resolution): void {
  resp.setHeader("cache-control", "no-store");
  resp.setHeader("referrer-policy", "no-referrer");
  resp.setHeader("x-robots-tag", "noindex");
  if (r.status === 302) {
    resp.statusCode = 302;
    resp.setHeader("location", r.location);
    resp.end();
    return;
  }
  resp.statusCode = r.status;
  resp.setHeader("content-type", "text/plain; charset=utf-8");
  resp.end(GONE_TEXT[r.status]);
}

/** The secure link page's words (ours; never the target). */
const SECURE_PAGE_TEXT =
  "Opening your link… If nothing happens, open this link in your browser. — جارٍ فتح الرابط… إذا لم يحدث شيء، افتح الرابط في المتصفح.";

/**
 * The secure link page (exported for tests): a nonce'd script reads the code from the fragment,
 * POSTs it to `/go/exchange` and replaces the page with the target. The code never leaves the
 * browser in a URL.
 */
export function secureLinkPage(nonce: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer"><title>Academorix</title></head><body><p>${SECURE_PAGE_TEXT}</p><script nonce="${nonce}">(function(){var m=/(?:^#|&)${SECURE_SHORT_FRAGMENT_KEY}=([A-Za-z0-9]+)/.exec(location.hash);if(!m)return;history.replaceState(null,"",location.pathname);fetch("/go/exchange",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({code:m[1]}),credentials:"omit",referrerPolicy:"no-referrer"}).then(function(r){return r.ok?r.json():null}).then(function(b){if(b&&b.location)location.replace(b.location);});})();</script></body></html>`;
}
