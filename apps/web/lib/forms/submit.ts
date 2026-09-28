/** Client side of the landing forms: POST the values, map the answer to UI state. */
import type { FormKind } from "./schemas";

export type SubmitResult =
  | { ok: true }
  | { ok: false; errors?: Record<string, string>; message: string };

const MESSAGES: Record<string, string> = {
  rate_limited: "Too many requests from this connection. Please try again in a few minutes.",
  unavailable: "This form is temporarily unavailable. Please email hello@academorix.com instead.",
  delivery_failed: "We couldn't send that just now. Please try again in a moment.",
};

export async function submitForm(kind: FormKind, values: Record<string, unknown>): Promise<SubmitResult> {
  try {
    const res = await fetch(`/api/forms/${kind}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; errors?: Record<string, string> };
    if (res.ok && body.ok) return { ok: true };
    return {
      ok: false,
      errors: body.errors,
      message: MESSAGES[body.error ?? ""] ?? "Some details need another look.",
    };
  } catch {
    return { ok: false, message: "You seem to be offline. Check your connection and try again." };
  }
}
