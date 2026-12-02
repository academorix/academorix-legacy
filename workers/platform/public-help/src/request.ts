/**
 * The answer request's body, parsed strictly (ADR 0083 section 4 "Signed out", A6).
 *
 * Accepted: `question`, `locale`, `turnstileToken` and an optional page context of
 * `{ v: 1, app, route, locale }` with `app` "landing" or "help" (academy sites come with S5).
 * Anything else is refused, so a user, member, academy or tenant id, a record or a UI action can
 * never ride along: the Worker is never given anyone's identity.
 */

import { asPublicLocale, isPublicLocale, type PublicLocale } from "./locales.ts";

/** The longest question, in characters (as the Encore path). */
export const QUESTION_MAX = 500;
/** The largest body read, in bytes. */
export const BODY_MAX_BYTES = 8192;
/** The longest Turnstile token accepted. */
export const TOKEN_MAX = 2048;

/** The public hosts that may ask (signed out only). */
export type PublicApp = "landing" | "help";

/** The signed-out page context: ids only, no record, no UI action. */
export interface PublicPageContext {
  v: 1;
  app: PublicApp;
  /** A public route id such as `landing.pricing` or `help.getting-started`. */
  route: string;
}

/** A parsed answer request. */
export interface AnswerRequest {
  question: string;
  locale: PublicLocale;
  turnstileToken: string;
  context: PublicPageContext | null;
}

/** Why a body was refused (a code, never the value). */
export type RequestRefusal =
  | "body_too_large"
  | "body_not_json"
  | "unknown_field"
  | "question_invalid"
  | "token_invalid"
  | "context_invalid";

/** The parse result. */
export type ParsedAnswerRequest =
  | { ok: true; value: AnswerRequest }
  | { ok: false; code: RequestRefusal };

const TOP_KEYS: ReadonlySet<string> = new Set(["question", "locale", "turnstileToken", "context"]);
const CONTEXT_KEYS: ReadonlySet<string> = new Set(["v", "app", "route", "locale"]);
const ROUTE_ID = /^(?:landing|help)(?:\.[a-z0-9][a-z0-9-]*){0,6}$/;

/** A question, cleaned: one line, bounded; null when empty or too long. */
export function cleanQuestion(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s && [...s].length <= QUESTION_MAX ? s : null;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

/** The page context, or null when absent; undefined when present but not acceptable. */
function parseContext(v: unknown): PublicPageContext | null | undefined {
  if (v === undefined || v === null) return null;
  if (!isPlainObject(v)) return undefined;
  if (Object.keys(v).some((k) => !CONTEXT_KEYS.has(k))) return undefined;
  if (v.v !== 1) return undefined;
  if (v.app !== "landing" && v.app !== "help") return undefined;
  if (typeof v.route !== "string" || v.route.length > 64 || !ROUTE_ID.test(v.route))
    return undefined;
  if (!v.route.startsWith(`${v.app}`)) return undefined;
  if (v.locale !== undefined && !isPublicLocale(v.locale)) return undefined;
  return { v: 1, app: v.app, route: v.route };
}

/** The request's JSON body as an answer request. */
export function parseAnswerBody(text: string): ParsedAnswerRequest {
  if (new TextEncoder().encode(text).length > BODY_MAX_BYTES)
    return { ok: false, code: "body_too_large" };
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return { ok: false, code: "body_not_json" };
  }
  if (!isPlainObject(body)) return { ok: false, code: "body_not_json" };
  if (Object.keys(body).some((k) => !TOP_KEYS.has(k))) return { ok: false, code: "unknown_field" };
  const question = cleanQuestion(body.question);
  if (!question) return { ok: false, code: "question_invalid" };
  const token = body.turnstileToken;
  if (typeof token !== "string" || !token || token.length > TOKEN_MAX)
    return { ok: false, code: "token_invalid" };
  const context = parseContext(body.context);
  if (context === undefined) return { ok: false, code: "context_invalid" };
  return {
    ok: true,
    value: { question, locale: asPublicLocale(body.locale), turnstileToken: token, context },
  };
}
