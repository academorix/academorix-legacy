/**
 * Client side of the founding application: the demo request's own plumbing (`/api/forms/demo`, the
 * page-language header, the same JSON body, rate limit, honeypot, team email and CRM hand-off),
 * read a little further than `src/functions/forms/submit.function.ts` so the form can draw its states: the request's
 * short reference when the server returns one (`ref`), and why a request failed in the words of
 * `siteSettings.forms.common.server`.
 */
// Relative, so the table test (scripts/__tests__/post-form.test.mjs) can load this file in node.
import { sendForm } from "../../../../functions/forms/post.function";
import type { FormServerCopy } from "@/src/constants/marketing/content";

export type ApplyResult =
  | { ok: true; reference?: string }
  | { ok: false; failure: keyof FormServerCopy; errors?: Record<string, string> };

const FAILURES: Record<string, keyof FormServerCopy> = {
  rate_limited: "rateLimited",
  unavailable: "unavailable",
  delivery_failed: "deliveryFailed",
};

/** A short reference is 8 hex characters (the handler's `ref`); anything else is ignored. */
const REFERENCE = /^[0-9a-f]{8}$/i;

export async function submitApplication(values: Record<string, unknown>): Promise<ApplyResult> {
  const reply = await sendForm("/api/forms/demo", values);
  if (!reply)
    return { ok: false, failure: navigator.onLine === false ? "offline" : "deliveryFailed" };
  const { body } = reply;
  if (reply.ok && body.ok) {
    const ref = typeof body.ref === "string" && REFERENCE.test(body.ref) ? body.ref : undefined;
    return { ok: true, reference: ref };
  }
  // A refused request (400, 413, 415) goes back to the fields; a server fault may be tried again.
  const failure =
    FAILURES[body.error ?? ""] ?? (reply.status >= 500 ? "deliveryFailed" : "invalid");
  return { ok: false, failure, errors: body.errors };
}
