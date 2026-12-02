/**
 * Request an app (ACA-2607; boards AppsStoreRequest, F5 option 1; apps/academorix/docs/src/internal/standards/ui.md "Request an app"):
 * the one rule for what a request may carry, read by the store's dialog, the store's route and the
 * support service, so the three never disagree.
 *
 * A request is three things the person typed (which tool, what it should do, an email to answer)
 * plus where it was sent from (`source`: the empty search or the store's other ways in) and the page's
 * language. Nothing else: no tenant, no user, no academy name and no child data travel in a request.
 * A signed-in member's academy and user come from their session on the server; the dialog only says
 * whether to attach the session's academy (`withAcademy`).
 *
 * The email is kept only to answer the request: `APP_REQUEST_RETENTION_DAYS` after it was sent, the
 * whole request is deleted (support's retention job), and an erased account takes its requests with it.
 */

/** How long a request (and the email in it) is kept: long enough to plan and answer it. */
export const APP_REQUEST_RETENTION_DAYS = 90;

/** The lengths a request's words may have, after cleaning. */
export const APP_REQUEST_LIMITS: {
  readonly tool: { readonly min: number; readonly max: number };
  readonly purpose: { readonly min: number; readonly max: number };
  readonly email: { readonly max: number };
} = {
  tool: { min: 2, max: 80 },
  purpose: { min: 10, max: 1000 },
  email: { max: 254 },
};

/** Where the dialog was opened: an empty search (the tool is filled in) or any other way in. */
export type AppRequestSource = "search" | "store";
export const APP_REQUEST_SOURCES: readonly AppRequestSource[] = ["search", "store"];

/** The store's languages (the landing's). */
export type AppRequestLocale = "en" | "ar" | "ru";
export const APP_REQUEST_LOCALES: readonly AppRequestLocale[] = ["en", "ar", "ru"];

/** A field the request got wrong. */
export type AppRequestProblem = "tool" | "purpose" | "email" | "source" | "locale";

/** What a request carries, as it arrives (any shape: it is checked here). */
export interface AppRequestInput {
  tool?: unknown;
  purpose?: unknown;
  email?: unknown;
  source?: unknown;
  locale?: unknown;
}

/** A request that passed the rule, its words cleaned. */
export interface AppRequest {
  tool: string;
  purpose: string;
  email: string;
  source: AppRequestSource;
  locale: AppRequestLocale;
}

export type AppRequestCheck =
  | { ok: true; request: AppRequest }
  | { ok: false; problems: AppRequestProblem[] };

/**
 * Whether a character is never kept: a control character (but tab and line feed), a zero-width mark,
 * a bidi control or the byte-order mark. Checked by code point, so no control character sits in a
 * pattern.
 */
function invisible(char: string): boolean {
  const n = char.codePointAt(0) ?? 0;
  return (
    (n <= 0x1f && n !== 0x09 && n !== 0x0a) ||
    (n >= 0x7f && n <= 0x9f) ||
    (n >= 0x200b && n <= 0x200f) ||
    (n >= 0x202a && n <= 0x202e) ||
    (n >= 0x2060 && n <= 0x2064) ||
    (n >= 0x2066 && n <= 0x2069) ||
    n === 0xfeff
  );
}

/** The text without its invisible characters. */
export function withoutInvisible(value: string): string {
  return [...value].filter((char) => !invisible(char)).join("");
}

/** One line: invisible characters out, every run of space (line breaks included) one space. */
export function cleanRequestLine(value: string): string {
  return withoutInvisible(value).replace(/\s+/gu, " ").trim();
}

/** Several lines: invisible characters out, spaces inside a line folded, at most one empty line. */
export function cleanRequestText(value: string): string {
  return withoutInvisible(value.replace(/\r\n?/gu, "\n"))
    .split("\n")
    .map((line) => line.replace(/[^\S\n]+/gu, " ").trim())
    .join("\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}

/**
 * A full address: one `@`, a dot in the domain, no space and no line break (it becomes a reply-to
 * header, so a line break could add a header of its own).
 */
const EMAIL = /^[^\s@<>()",;:\\]+@[^\s@<>()",;:\\]+\.[^\s@<>()",;:\\]{2,}$/u;

/** The address as it is kept: invisible characters and spaces out, lower case. */
export function cleanRequestEmail(value: string): string {
  return withoutInvisible(value).replace(/\s+/gu, "").toLowerCase();
}

export function isRequestEmail(value: string): boolean {
  return value.length <= APP_REQUEST_LIMITS.email.max && EMAIL.test(value);
}

const within = (value: string, limit: { min: number; max: number }) =>
  [...value].length >= limit.min && [...value].length <= limit.max;

const isSource = (v: unknown): v is AppRequestSource => APP_REQUEST_SOURCES.some((s) => s === v);
const isLocale = (v: unknown): v is AppRequestLocale => APP_REQUEST_LOCALES.some((l) => l === v);

/** Check and clean a request. Pure: every caller (dialog, route, service) runs the same rule. */
export function checkAppRequest(input: AppRequestInput): AppRequestCheck {
  const tool = typeof input.tool === "string" ? cleanRequestLine(input.tool) : "";
  const purpose = typeof input.purpose === "string" ? cleanRequestText(input.purpose) : "";
  const email = typeof input.email === "string" ? cleanRequestEmail(input.email) : "";
  const problems: AppRequestProblem[] = [];
  if (!within(tool, APP_REQUEST_LIMITS.tool)) problems.push("tool");
  if (!within(purpose, APP_REQUEST_LIMITS.purpose)) problems.push("purpose");
  if (!isRequestEmail(email)) problems.push("email");
  if (!isSource(input.source)) problems.push("source");
  if (!isLocale(input.locale)) problems.push("locale");
  if (problems.length > 0 || !isSource(input.source) || !isLocale(input.locale))
    return { ok: false, problems };
  return {
    ok: true,
    request: { tool, purpose, email, source: input.source, locale: input.locale },
  };
}

/** The short reference a sender is shown for a request id (a UUID): "AR-" and its first 8 hex digits. */
export function appRequestReference(id: string): string {
  return `AR-${id.replace(/-/gu, "").slice(0, 8).toUpperCase()}`;
}
