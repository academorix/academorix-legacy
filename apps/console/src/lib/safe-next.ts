/*
 * The post-sign-in destination (`?next=`): only a same-app path, never another origin. A plain
 * dashboard path may keep its query string (filters, a selected record, `?welcome=1`; CON-028);
 * the path part alone decides, so a query can't turn it into another host.
 */

/** A dashboard path, optionally with a query string of URL-safe characters. */
const APP_PATH = /^(\/[\w-]+)*\/?(\?[\w.~%&=+,:@-]*)?$/;
/** The one longer query a post-sign-in destination may carry: the invite link's token. */
const INVITE_NEXT = /^\/invite\/accept\?token=[\w.~-]+$/;
/** …and the custom-domain hand-off's PKCE request (worker/custom-host.ts builds it). */
const CUSTOM_HOST_NEXT =
  /^\/custom-host\?return=[a-z0-9.-]+&state=[\w-]{16,128}&code_challenge=[\w.~-]{43,128}$/;

/** Only same-app dashboard paths are accepted as a post-sign-in destination. */
export function safeNext(next: string | null | undefined): string {
  return next &&
    (APP_PATH.test(next) || INVITE_NEXT.test(next) || CUSTOM_HOST_NEXT.test(next)) &&
    !next.startsWith("//") &&
    next.split("?")[0] !== "/sign-in"
    ? next
    : "/";
}
