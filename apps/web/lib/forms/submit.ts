/** Client side of the landing forms: POST the values, map the answer to UI state. */
import { localeOfPath } from "@/lib/i18n/locale";
import type { FormServerCopy } from "@/lib/marketing/content";

import { PAGE_LOCALE_HEADER } from "./acknowledge";
import type { FormKind } from "./schemas";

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
  try {
    const res = await fetch(`/api/forms/${kind}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // The page's language, for the visitor's acknowledgement email (NL2).
        [PAGE_LOCALE_HEADER]: localeOfPath(window.location.pathname),
      },
      body: JSON.stringify(values),
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      errors?: Record<string, string>;
    };
    if (res.ok && body.ok) return { ok: true };
    return { ok: false, errors: body.errors, failure: FAILURES[body.error ?? ""] ?? "invalid" };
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
