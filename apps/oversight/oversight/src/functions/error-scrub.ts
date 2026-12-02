/*
 * What an error report may carry (apps/academorix/docs/src/internal/adr/0008-sentry-mobile-errors.md, ACA-812). No imports: the node test runs
 * this file as it is, and the reporter (`lib/sentry.ts`) hands it every event and breadcrumb before one is sent.
 *
 * The rule is a list of what is kept, never a list of what is dropped:
 *   - no user, no IP, no cookies, no headers, no request body, no query string, no fragment, no extra data;
 *   - an address keeps its origin (the authority's host) and its route words only: every path segment that is not
 *     a word of the app's routes (`ROUTE_WORDS`) becomes `:id`, so a record id, a slug, an invitation token or a
 *     name never leaves the page (`/cases/case_7f3/appeal?x=1#t` is `/cases/:id/appeal`);
 *   - navigation is the only breadcrumb, with its addresses reduced the same way;
 *   - a message has emails, ids, dates, long numbers, long tokens and addresses replaced by `[redacted]`, and an
 *     `ApiError`'s message (the server's words, which may name a person or a record) is withheld whole;
 *   - tags are an allowlist of value-free codes (`TAG_KEYS`): where the fault was caught, the error's stable code
 *     and the server's request id (the call's id, not a person's).
 * An official's session and a record's content (a name, a case, a request) never reach a report.
 */

export const REDACTED = "[redacted]";

/**
 * Every fixed word of the app's routes (`app.tsx` and the nested route tables). A segment outside this list is a
 * value and is sent as `:id`. `error-scrub.test.ts` reads the route tables and fails when a new route word is
 * missing here; a missing word is only ever over-redacted, never leaked.
 */
export const ROUTE_WORDS: ReadonlySet<string> = new Set([
  "__error",
  "__error-chunk",
  "academies",
  "academy-side",
  "account",
  "alerts",
  "api",
  "appeal",
  "applications",
  "approvals",
  "assistant",
  "audit",
  "badge",
  "beta",
  "calls",
  "cases",
  "checklist",
  "compare",
  "confirm-visit",
  "corrective",
  "evidence",
  "exceptions",
  "finding",
  "findings",
  "handshake",
  "inspections",
  "inspector",
  "invitation",
  "invite",
  "ladder",
  "links",
  "map",
  "maps",
  "minister",
  "national",
  "new",
  "note",
  "outbox",
  "overview",
  "participation",
  "photo",
  "pilot",
  "portal",
  "pricing",
  "publish",
  "referral",
  "register",
  "report",
  "reports",
  "request",
  "request-access",
  "requests",
  "requirements",
  "reviews",
  "route",
  "rulebook",
  "safeguarding",
  "score",
  "setup",
  "share",
  "signed-out",
  "signoff",
  "sso-confirmed",
  "standards",
  "time",
  "view",
  "visits",
  "wall",
]);

/** A path with every segment that is not a route word as `:id`; no query, no fragment. */
export function normalizeRoute(path: string): string {
  const bare = path.split(/[?#]/, 1)[0] ?? "";
  const segments = bare.split("/").filter((s) => s !== "");
  if (segments.length === 0) return "/";
  return `/${segments.map((s) => (ROUTE_WORDS.has(s) ? s : ":id")).join("/")}`;
}

/** An address reduced to its origin and its route words; a relative one to its route words. */
export function scrubUrl(value: string): string {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return REDACTED;
    return `${url.origin}${normalizeRoute(url.pathname)}`;
  } catch {
    return normalizeRoute(value);
  }
}

const URL_G = /\bhttps?:\/\/[^\s"'<>()]+/g;
const EMAIL_G = /[^\s@"'<>()]+@[^\s@"'<>()]+\.[^\s@"'<>()]+/g;
const UUID_G = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
/** A prefixed id with a digit in it (`case_7f3`, `ath_01J…`, `INS-2026-0042`). */
const PREFIXED_ID_G = /\b[A-Za-z]{2,10}[_-][A-Za-z0-9_-]*\d[A-Za-z0-9_-]*/g;
/** A long run of token characters (a token, a signature, a hash; each part of a JWT). */
const LONG_TOKEN_G = /[A-Za-z0-9_\-+=]{32,}/g;
const ISO_DATE_G = /\b\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+Z?)?\b/g;
const DIGIT_RUN_G = /\d[\d\s().-]{4,}\d/g;
const MAX_MESSAGE = 300;

/** A message with addresses, emails, ids, dates, tokens and long numbers replaced by `[redacted]`, then capped. */
export function scrubMessage(value: string): string {
  // Redact before capping: a cut through an email or a number would leave a part the patterns miss.
  return value
    .replace(URL_G, (u) => scrubUrl(u))
    .replace(EMAIL_G, REDACTED)
    .replace(UUID_G, REDACTED)
    .replace(ISO_DATE_G, REDACTED)
    .replace(PREFIXED_ID_G, REDACTED)
    .replace(LONG_TOKEN_G, REDACTED)
    .replace(DIGIT_RUN_G, REDACTED)
    .slice(0, MAX_MESSAGE);
}

/** The tags a report may carry. Anything else on an event is removed before it is sent. */
export const TAG_KEYS: readonly string[] = ["area", "stale_chunk", "code", "reason", "request_id"];
const TAG_VALUE = /^[A-Za-z0-9._:-]{1,64}$/;

/** The slice of an SDK breadcrumb the scrub reads. */
export interface ScrubbableBreadcrumb {
  category?: string;
  message?: string;
  data?: Record<string, unknown>;
}

/** Keep a navigation breadcrumb with its addresses reduced to route words; drop every other kind. */
export function scrubBreadcrumb<T extends ScrubbableBreadcrumb>(crumb: T): T | null {
  if (crumb.category !== "navigation") return null;
  const data: Record<string, unknown> = {};
  for (const key of ["from", "to"]) {
    const value = crumb.data?.[key];
    if (typeof value === "string") data[key] = scrubUrl(value);
  }
  return { ...crumb, message: undefined, data };
}

/** The slice of an SDK error event that can carry personal data. */
export interface ScrubbableEvent {
  user?: unknown;
  server_name?: string;
  extra?: unknown;
  message?: string;
  transaction?: string;
  tags?: Record<string, unknown>;
  request?: {
    url?: string;
    cookies?: unknown;
    headers?: unknown;
    data?: unknown;
    query_string?: unknown;
    env?: unknown;
  };
  exception?: { values?: Array<{ type?: string; value?: string }> };
  breadcrumbs?: ScrubbableBreadcrumb[];
}

/** An event with everything outside the rule above removed. Mutates and returns the same event. */
export function scrubEvent<T extends ScrubbableEvent>(event: T): T {
  const e: ScrubbableEvent = event;
  delete e.user;
  delete e.server_name;
  delete e.extra;
  if (e.request) {
    delete e.request.cookies;
    delete e.request.headers;
    delete e.request.data;
    delete e.request.query_string;
    delete e.request.env;
    if (e.request.url) e.request.url = scrubUrl(e.request.url);
  }
  if (e.message) e.message = scrubMessage(e.message);
  if (e.transaction) e.transaction = normalizeRoute(e.transaction);
  if (e.tags) {
    for (const [key, value] of Object.entries(e.tags))
      if (!TAG_KEYS.includes(key) || typeof value !== "string" || !TAG_VALUE.test(value))
        delete e.tags[key];
  }
  for (const ex of e.exception?.values ?? []) {
    if (ex.type === "ApiError") ex.value = REDACTED;
    else if (ex.value) ex.value = scrubMessage(ex.value);
  }
  if (e.breadcrumbs) {
    e.breadcrumbs = e.breadcrumbs.flatMap((b) => {
      const kept = scrubBreadcrumb(b);
      return kept ? [kept] : [];
    });
  }
  return event;
}

/** What an `ApiError` of `@academorix/oversight-api` looks like to a file that imports nothing. */
interface ApiErrorShape {
  name: "ApiError";
  code: string;
  reason?: unknown;
  errorCode?: unknown;
  requestId?: unknown;
  retryAfterSeconds?: unknown;
  why?: unknown;
}

/** An error's name, read with a guard (anything can be thrown). */
function nameOf(error: object): unknown {
  return "name" in error ? error.name : undefined;
}

function asApiError(error: unknown): ApiErrorShape | null {
  if (typeof error !== "object" || error === null) return null;
  if (nameOf(error) !== "ApiError" || !("code" in error) || typeof error.code !== "string")
    return null;
  return {
    name: "ApiError",
    code: error.code,
    reason: "reason" in error ? error.reason : undefined,
    errorCode: "errorCode" in error ? error.errorCode : undefined,
    requestId: "requestId" in error ? error.requestId : undefined,
    retryAfterSeconds: "retryAfterSeconds" in error ? error.retryAfterSeconds : undefined,
    why: "why" in error ? error.why : undefined,
  };
}

/**
 * Whether a caught fault is worth a report. A server's answer the official can act on (refused, not found, a
 * field to fix, signed out, a conflict, a limit) is not a fault; neither is a call the page cancelled, a step whose
 * endpoint does not exist yet (`NotAvailableError`), nor a server that asked to be called later (`Retry-After`).
 * An `unavailable` with none of those (a server fault, a call that never answered) and every other error are.
 */
export function shouldReport(error: unknown): boolean {
  if (typeof error === "object" && error !== null && nameOf(error) === "AbortError") return false;
  const api = asApiError(error);
  if (!api) return true;
  if (api.code !== "unavailable") return false;
  return api.why === undefined && api.retryAfterSeconds === undefined;
}

/** Where a fault was caught, from `lib/error-reporting.ts` (its `ErrorContext`). */
export interface FaultArea {
  area: string;
  staleChunk?: boolean;
}

/** The value-free tags of one report: the area, a stale chunk, and an `ApiError`'s codes and request id. */
export function faultTags(error: unknown, context: FaultArea): Record<string, string> {
  const tags: Record<string, string> = { area: context.area };
  if (context.staleChunk) tags.stale_chunk = "yes";
  const api = asApiError(error);
  if (api) {
    tags.code = api.code;
    const reason = typeof api.errorCode === "string" ? api.errorCode : api.reason;
    if (typeof reason === "string") tags.reason = reason;
    if (typeof api.requestId === "string") tags.request_id = api.requestId;
  }
  for (const [key, value] of Object.entries(tags)) if (!TAG_VALUE.test(value)) delete tags[key];
  return tags;
}
