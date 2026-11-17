/**
 * Client side of the demo request: the same POST as `lib/forms/submit.ts` (`/api/forms/demo`, the
 * page-language header, the same JSON body), read a little further so the 2026-11 page can draw
 * its states: the request's short reference when the server returns one (`ref`), and how long a
 * rate limit lasts (`Retry-After`). Nothing else about the request changes.
 */
import { PAGE_LOCALE_HEADER } from "@/lib/forms/acknowledge";
import { localeOfPath } from "@/lib/i18n/locale";

/** Why a request did not go through, as the page shows it. `invalid` goes back to the fields. */
export type DemoFailure = "invalid" | "retry" | "offline" | "wait" | "mail";

export type DemoResult =
  | { ok: true; reference?: string }
  | {
      ok: false;
      failure: DemoFailure;
      errors?: Record<string, string>;
      /** Seconds before a rate-limited request may be tried again. */
      retryAfter?: number;
    };

const FAILURES: Record<string, DemoFailure> = {
  rate_limited: "wait",
  unavailable: "mail",
  delivery_failed: "retry",
};

/** A short reference is 8 hex characters (the handler's `ref`); anything else is ignored. */
const REFERENCE = /^[0-9a-f]{8}$/i;

export async function submitDemo(values: Record<string, unknown>): Promise<DemoResult> {
  let res: Response;
  try {
    res = await fetch("/api/forms/demo", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // The page's language, for the visitor's acknowledgement email (NL2).
        [PAGE_LOCALE_HEADER]: localeOfPath(window.location.pathname),
      },
      body: JSON.stringify(values),
    });
  } catch {
    return { ok: false, failure: navigator.onLine === false ? "offline" : "retry" };
  }
  const body = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    errors?: Record<string, string>;
    ref?: unknown;
  };
  if (res.ok && body.ok) {
    const ref = typeof body.ref === "string" && REFERENCE.test(body.ref) ? body.ref : undefined;
    return { ok: true, reference: ref };
  }
  // A refused request (400, 413, 415) goes back to the fields; a server fault may be tried again.
  const failure = FAILURES[body.error ?? ""] ?? (res.status >= 500 ? "retry" : "invalid");
  const after = Number(res.headers.get("Retry-After"));
  return {
    ok: false,
    failure,
    errors: body.errors,
    retryAfter: Number.isFinite(after) && after > 0 ? after : undefined,
  };
}
