/**
 * The one POST every landing form sends, and the one reading of the endpoint's answer. Pure
 * TypeScript (no JSX, no browser global read at import time), so a node test can import it.
 *
 * `sendForm` is the request and nothing else: URL, `POST`, the JSON content type, the page's
 * language header (`x-page-locale`, for the visitor's acknowledgement email) and `JSON.stringify`
 * of the values as given (so the honeypot field stays where the caller put it). It passes no
 * `credentials`, `cache`, `keepalive` or `signal`. It makes exactly one `fetch` call and reports
 * either "the request did not get an answer" or the answer as it came (status, `ok`, the
 * `Retry-After` number, the JSON body or `{}` when the body is not JSON).
 *
 * `postForm` reads that answer into the kinds a form has a state for (`FormAnswer`). The older
 * client functions (`submitForm`, `submitDemo`, `submitApplication`, the inline posts) keep their
 * own failure names as thin adapters over `sendForm`: they differ in how a status or an error
 * code is named, not in the request, and `scripts/__tests__/post-form.test.mjs` pins both.
 */
import { localeOfPath } from "../i18n/locale.function";
import type { FormServerCopy } from "../../constants/marketing/content";
import { PAGE_LOCALE_HEADER } from "./acknowledge.function";

/** What a form endpoint answered, in the few kinds a form has a state for. */
export type FormAnswer =
  /** `200 { ok: true }`; `reference` when the endpoint names the request. */
  | { kind: "sent"; reference?: string }
  /** `200 { ok: true, already: true }`: the endpoint's idempotent answer for a known address. */
  | { kind: "already" }
  /** `400 { errors }`: field messages from the shared schema. */
  | { kind: "invalid"; errors: Record<string, string> }
  /** `429`: wait `retryAfter` seconds. */
  | { kind: "limit"; retryAfter: number }
  /** Anything else: the server could not take it (`failure` picks the words). */
  | { kind: "failed"; failure: keyof FormServerCopy };

/** The JSON an endpoint answers with (every key is optional; an unreadable body is `{}`). */
export type FormBody = {
  ok?: boolean;
  already?: boolean;
  reference?: string;
  ref?: unknown;
  error?: string;
  errors?: Record<string, string>;
};

/** An answer as it came, before any caller names it. */
export type FormReply = {
  status: number;
  ok: boolean;
  /** `Number(headers.get("Retry-After"))`: `0` when absent, `NaN` for an HTTP date. */
  retryAfter: number;
  /** The parsed JSON, or `{}` when the body is not JSON. */
  body: FormBody;
};

/** `null` is "no answer" (the request failed before one came: network, or no page to read). */
export type FormOutcome = FormReply | null;

const FAILURES: Record<string, keyof FormServerCopy> = {
  unavailable: "unavailable",
  delivery_failed: "deliveryFailed",
  // Cloudflare Turnstile on the contact form (ACA-2952 wave 2): a refused or missing check reads
  // as "couldn't send, try again" (the next try asks for a fresh token); Cloudflare down as
  // "unavailable". Never the "invalid" banner: the visitor's fields are fine.
  turnstile_required: "deliveryFailed",
  turnstile_failed: "deliveryFailed",
  turnstile_unavailable: "unavailable",
};

/** Seconds to wait when a 429 names no `Retry-After`. */
const DEFAULT_WAIT = 60;

/** True when the browser says it has no connection (false where there is no `navigator`). */
export function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/** One `fetch`: the shared request. `null` when it threw (the caller names the failure). */
export async function sendForm(url: string, values: Record<string, unknown>): Promise<FormOutcome> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // The page's language, for the visitor's acknowledgement email (NL2).
        [PAGE_LOCALE_HEADER]: localeOfPath(window.location.pathname),
      },
      body: JSON.stringify(values),
    });
  } catch {
    return null;
  }
  const body = (await res.json().catch(() => ({}))) as FormBody;
  return {
    status: res.status,
    ok: res.ok,
    retryAfter: Number(res.headers.get("Retry-After")),
    body,
  };
}

/** Post a form's JSON to its endpoint (with the page's language) and read the answer. */
export async function postForm(url: string, values: Record<string, unknown>): Promise<FormAnswer> {
  const reply = await sendForm(url, values);
  if (!reply) return { kind: "failed", failure: isOffline() ? "offline" : "deliveryFailed" };
  try {
    const { body, status } = reply;
    if (reply.ok && body.ok) {
      if (body.already === true) return { kind: "already" };
      return { kind: "sent", reference: body.reference };
    }
    if (status === 429 || body.error === "rate_limited") {
      const wait = reply.retryAfter;
      return { kind: "limit", retryAfter: wait > 0 ? Math.ceil(wait) : DEFAULT_WAIT };
    }
    if (body.errors && Object.keys(body.errors).length)
      return { kind: "invalid", errors: body.errors };
    const failure =
      FAILURES[body.error ?? ""] ??
      (status === 404 || status === 503
        ? "unavailable"
        : status >= 500
          ? "deliveryFailed"
          : "invalid");
    return { kind: "failed", failure };
  } catch {
    // A body of JSON `null` has no fields to read: it is a failure like any other.
    return { kind: "failed", failure: isOffline() ? "offline" : "deliveryFailed" };
  }
}
