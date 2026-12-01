/** Client side of the landing forms: POST the values, map the answer to UI state. */
import type { FormServerCopy } from "#constants/marketing/content/index";
import { sendForm } from "./post.function";
import type { FormKind } from "./schemas.function";

/** Which `siteSettings.forms.common.server` message explains a failed submit. */
export type SubmitFailure = keyof FormServerCopy;

export type SubmitResult =
  | { ok: true }
  | { ok: false; errors?: Record<string, string>; failure: SubmitFailure };

const FAILURES: Record<string, SubmitFailure> = {
  rate_limited: "rateLimited",
  unavailable: "unavailable",
  delivery_failed: "deliveryFailed",
};

export async function submitForm(
  kind: FormKind,
  values: Record<string, unknown>,
): Promise<SubmitResult> {
  const reply = await sendForm(`/api/forms/${kind}`, values);
  if (!reply) return { ok: false, failure: "offline" };
  try {
    const { body } = reply;
    if (reply.ok && body.ok) return { ok: true };
    return { ok: false, errors: body.errors, failure: FAILURES[body.error ?? ""] ?? "invalid" };
  } catch {
    // A body of JSON `null` has no fields to read; the old code named it like a network failure.
    return { ok: false, failure: "offline" };
  }
}

/**
 * The answer of the two inline lead forms (enterprise, Oversight briefing): the same request, but a
 * missing page (404) or any server fault (5xx) is `unavailable`, and anything else the server
 * refused is `invalid`. Any failure to read the answer is `offline`, as in `submitForm`.
 */
export async function submitLeadForm(
  url: string,
  values: Record<string, unknown>,
): Promise<SubmitResult> {
  const reply = await sendForm(url, values);
  if (!reply) return { ok: false, failure: "offline" };
  try {
    const { body, status } = reply;
    if (reply.ok && body.ok) return { ok: true };
    const failure =
      FAILURES[body.error ?? ""] ?? (status === 404 || status >= 500 ? "unavailable" : "invalid");
    return { ok: false, errors: body.errors, failure };
  } catch {
    return { ok: false, failure: "offline" };
  }
}

/**
 * Field errors from the server, shown in the page's language: a field the server rejected gets
 * the form's own (CMS) message for that field when it has one.
 */
export function localizeFieldErrors<K extends string>(
  server: Record<string, string> | undefined,
  messages: Partial<Record<K, string>>,
): Partial<Record<K, string>> {
  const out: Partial<Record<K, string>> = {};
  for (const [k, v] of Object.entries(server ?? {})) out[k as K] = messages[k as K] ?? v;
  return out;
}
