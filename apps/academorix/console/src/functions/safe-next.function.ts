import { CONNECT_NEXT } from "../components/website/widgets/connect-model";

import { DESKTOP_AUTHORIZE_NEXT } from "./desktop-browser-sign-in.function";
import { AI_APPROVE_NEXT } from "./ai-approve";
import { AI_BRIEF_STOP_NEXT } from "./ai-brief-stop";
import { AUTHORITY_INVITE_NEXT } from "./authority-invite";
import { OAUTH_AUTHORIZE_NEXT } from "./oauth-authorize";
import { isProductNext } from "./product-apps.function";

/**
 * The one query string a post-sign-in destination may carry: the custom-domain hand-off's PKCE
 * request (src/worker/custom-host.ts builds it), besides the desktop app's authorize request and a
 * website widget's connect request (`CONNECT_NEXT`).
 */
const CUSTOM_HOST_NEXT =
  /^\/custom-host\?return=[a-z0-9.-]+&state=[\w-]{16,128}&code_challenge=[\w.~-]{43,128}$/;

/**
 * An invite link (`/i/<code>`) is never a destination (ACA-2144): an invite comes back as the bare
 * `/invite/accept`, the browser's httpOnly cookie holds it, and a `next` that carries a code or a
 * token is refused.
 */
const INVITE_LINK = /^\/i(?:\/|$)/i;

/** Only same-app dashboard paths are accepted as a post-sign-in destination. */
export function safeNext(next: string | null | undefined): string {
  return next &&
    (/^(\/[\w-]+)*\/?$/.test(next) ||
      CUSTOM_HOST_NEXT.test(next) ||
      DESKTOP_AUTHORIZE_NEXT.test(next) ||
      // An outside assistant's OAuth request (ACA-2714): the consent page checks it with the server.
      OAUTH_AUTHORIZE_NEXT.test(next) ||
      // An email approval link (ACA-2724): the page checks it with the server.
      AI_APPROVE_NEXT.test(next) ||
      // A morning brief's opt-out link (ACA-2736): the page checks it with the server.
      AI_BRIEF_STOP_NEXT.test(next) ||
      // An Oversight invitation (ACA-2998 F22): the page holds the token and checks it with the server.
      AUTHORITY_INVITE_NEXT.test(next) ||
      // A website widget's connect request (the shop's plugin asks to be connected).
      CONNECT_NEXT.test(next) ||
      // A product app's page (Venue, `/venue/…`) with the bounded query it may carry back (ADR 0079).
      isProductNext(next)) &&
    !next.startsWith("//") &&
    !INVITE_LINK.test(next) &&
    next !== "/sign-in"
    ? next
    : "/";
}
