import { normalizePath, PERSON_ID_PREFIXES, REDACTED } from "./redact";

/*
 * Error-report scrubbing (backlog 1.3): the same child-PII rule as product analytics, applied to
 * what an error tracker (Sentry) is about to send from the console, the landing and the mobile
 * app. Structural types only, so the core stays free of any SDK. The apps call these from the
 * SDK's `beforeSend` / `beforeBreadcrumb`; tested in error-scrub.test.ts.
 */

const EMAIL_G = /[^\s@"'<>]+@[^\s@"'<>]+\.[^\s@"'<>]+/g;
const DIGIT_RUN_G = /\d[\d\s().-]{5,}\d/g;
const ISO_DATE_G = /\b\d{4}-\d{2}-\d{2}\b/g;
const PERSON_ID_G = new RegExp(`\\b(?:${PERSON_ID_PREFIXES.join("|")})_[A-Za-z0-9_-]+`, "g");
/** ACA-2144: a staff invite token (`ten_….<random>`), and the code of an invite link (`/i/<code>`). */
const INVITE_TOKEN_G = /\bten_[0-9a-z]{26}\.[\w-]+/g;
const INVITE_LINK_G = /\/i\/[0-9A-Za-z-]{4,16}/g;
/**
 * ACA-2952: a credential in a URL's query or fragment that reached a message (`?token=…`, `#code=…`,
 * `&s=…`): the key stays, the value goes.
 */
/** ACA-2952: an older link's token in a path segment that reached a message (`/join/<token>`). */
const CREDENTIAL_SEGMENT_G =
  /\/(join|s|pay|c|live|delete-account|invitation|~preview)\/[A-Za-z0-9._~%-]{6,}/g;
const CREDENTIAL_PARAM_G =
  /([?#&](?:token|code|t|s|otp|pin|key|secret|signature|password)=)[^&#\s"'<>]+/gi;
const MAX_MESSAGE = 300;

/** An error message with emails, person ids, dates and long digit runs replaced by `[redacted]`. */
export function scrubMessage(value: string): string {
  // Redact before capping: a cut through an email or number would leave a part the patterns miss.
  return value
    .replace(INVITE_TOKEN_G, REDACTED)
    .replace(INVITE_LINK_G, `/i/${REDACTED}`)
    .replace(CREDENTIAL_PARAM_G, `$1${REDACTED}`)
    .replace(CREDENTIAL_SEGMENT_G, `/$1/${REDACTED}`)
    .replace(EMAIL_G, REDACTED)
    .replace(PERSON_ID_G, REDACTED)
    .replace(ISO_DATE_G, REDACTED)
    .replace(DIGIT_RUN_G, REDACTED)
    .slice(0, MAX_MESSAGE);
}

/** A URL reduced to its origin and a normalised path: no query, no fragment, no ids. */
export function scrubUrl(value: string): string {
  try {
    const u = new URL(value);
    return `${u.origin}${normalizePath(u.pathname)}`;
  } catch {
    return normalizePath(value);
  }
}

/** The slice of an SDK error event that can carry personal data. */
export interface ScrubbableEvent {
  user?: unknown;
  server_name?: string;
  message?: string;
  transaction?: string;
  extra?: unknown;
  request?: {
    url?: string;
    cookies?: unknown;
    headers?: unknown;
    data?: unknown;
    query_string?: unknown;
  };
  exception?: { values?: Array<{ value?: string }> };
  breadcrumbs?: ScrubbableBreadcrumb[];
}

/** The slice of an SDK breadcrumb the scrub reads. */
export interface ScrubbableBreadcrumb {
  category?: string;
  message?: string;
  data?: Record<string, unknown>;
}

/** A passkey breadcrumb's facts: a ceremony, a WebAuthn error name, an app (words, nothing else). */
const PASSKEY_FACT = /^[A-Za-z_]{1,32}$/;

/**
 * Keep a navigation breadcrumb with its routes normalised (`/players/ath_1?x=1` → `/players/:id`)
 * and the value-free passkey failure (ACA-2765: `passkey.client_failed` with the ceremony, the
 * error name and the app, each a plain word); drop every other breadcrumb (console and network
 * breadcrumbs carry messages and URLs).
 */
export function scrubBreadcrumb<T extends ScrubbableBreadcrumb>(crumb: T): T | null {
  if (crumb.category === "passkey") {
    const facts: Record<string, unknown> = {};
    for (const k of ["ceremony", "name", "app"]) {
      const v = crumb.data?.[k];
      if (typeof v === "string" && PASSKEY_FACT.test(v)) facts[k] = v;
    }
    return { ...crumb, message: "passkey.client_failed", data: facts };
  }
  if (crumb.category !== "navigation") return null;
  const data: Record<string, unknown> = {};
  for (const k of ["from", "to", "url"]) {
    const v = crumb.data?.[k];
    if (typeof v === "string") data[k] = normalizePath(v);
  }
  return { ...crumb, message: undefined, data };
}

/**
 * Drop what can identify a person from an error event: the user, IP, cookies, headers, request
 * body, extra data and server name; reduce the URL, transaction and breadcrumbs to normalised
 * routes; scrub emails, person ids, dates and long numbers out of every message.
 */
export function scrubErrorEvent<T extends ScrubbableEvent>(event: T): T {
  const e: ScrubbableEvent = event;
  delete e.user;
  delete e.server_name;
  delete e.extra;
  if (e.request) {
    delete e.request.cookies;
    delete e.request.headers;
    delete e.request.data;
    delete e.request.query_string;
    if (e.request.url) e.request.url = scrubUrl(e.request.url);
  }
  if (e.message) e.message = scrubMessage(e.message);
  if (e.transaction) e.transaction = normalizePath(e.transaction);
  for (const ex of e.exception?.values ?? []) if (ex.value) ex.value = scrubMessage(ex.value);
  if (e.breadcrumbs) {
    e.breadcrumbs = e.breadcrumbs.flatMap((b) => {
      const kept = scrubBreadcrumb(b);
      return kept ? [kept] : [];
    });
  }
  return event;
}
