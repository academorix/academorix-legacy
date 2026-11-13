/**
 * Fallback when the form email could not be sent (Resend down, or `ResendApiKey` unset): the
 * submission goes to the backend (`POST /public/marketing/website-leads`), which keeps it and
 * retries the email until the team inbox has it — so a visitor's request is never lost.
 *
 * CRM hand-off (`handOffLead`): only while the landing's own switch `CRM_HANDOFF` is `on` (default
 * off), a demo or DPA lead the landing DID email goes to the same endpoint after the response,
 * marked `emailed: true`, with the edge proof, so the backend can pass it to the Twenty CRM (flag
 * `marketing.crm.twenty`, off by default). It is never emailed or acknowledged twice. Turn it on
 * only for an environment whose API runs in the UAE (after the AWS cutover): until then the
 * hand-off would send every lead to the API's current region for nothing.
 *
 * The API origin is `ACADEMORIX_API_URL` (as for share links). Only what the visitor typed, the
 * form kind, a reference, the page's language and their IP (for the backend's rate limit) leave
 * this server.
 */
import { resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";

import type { Locale } from "../i18n/locale";
import { HONEYPOT, type FormKind, type FormValues } from "./schemas";

/** The values as `name: value` rows (lists joined), without the honeypot and consent. */
export function leadFields(values: Record<string, unknown>): { name: string; value: string }[] {
  return Object.entries(values)
    .filter(([k, v]) => k !== HONEYPOT && k !== "consent" && v !== undefined && v !== null)
    .map(([name, v]) => ({
      name,
      value: (Array.isArray(v) ? v.join(", ") : String(v)).slice(0, 2000),
    }));
}

export async function persistLead<K extends FormKind>(
  kind: K,
  values: FormValues<K>,
  /** Full UUID: the backend dedupes on it; logs show its first 8 characters (the `ref`). */
  id: string,
  clientIp: string,
  /** The page's language: the backend acknowledges the visitor in it (NL2). */
  locale: Locale,
  /** True for the CRM hand-off of a lead the landing already emailed (`handOffLead`). */
  emailed = false,
): Promise<boolean> {
  const ref = id.slice(0, 8);
  const mode = resolveApiMode(
    process.env.ACADEMORIX_API_URL,
    undefined,
    resolveAppEnv(process.env.ACADEMORIX_APP_ENV),
  );
  if (mode.mode !== "http") {
    // The hand-off is optional: without a backend (local dev) there is nothing to hand off to.
    if (!emailed) console.error(`[forms] ${kind} ${ref}: no API origin to keep the submission`);
    return false;
  }
  try {
    const res = await fetch(`${mode.baseURL}/public/marketing/website-leads`, {
      method: "POST",
      // A redirect must never carry the proof header to another host.
      redirect: "manual",
      headers: {
        "Content-Type": "application/json",
        // Forwarded only with our Worker's proof (the EDGE_WORKER_SHARED_SECRET binding the owner
        // sets; the API's `EdgeWorkerSharedSecret`); without it the API limits by this Worker's address.
        // The proof also lets the API accept the CRM hand-off at all (it drops one without it).
        ...(process.env.EDGE_WORKER_SHARED_SECRET
          ? { "X-Academorix-Edge-Proof": process.env.EDGE_WORKER_SHARED_SECRET }
          : {}),
        ...(clientIp !== "unknown" && process.env.EDGE_WORKER_SHARED_SECRET
          ? { "X-Forwarded-For": clientIp }
          : {}),
      },
      body: JSON.stringify({
        kind,
        ref: id,
        email: values.email,
        locale,
        fields: leadFields(values as Record<string, unknown>),
        ...(emailed ? { emailed: true } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error(`[forms] ${kind} ${ref}: backend answered ${res.status}`);
      return false;
    }
    if (!emailed) console.warn(`[forms] ${kind} ${ref}: kept by the backend for retry`);
    return true;
  } catch (error) {
    console.error(
      `[forms] ${kind} ${ref}: backend unreachable (${error instanceof Error ? error.name : "error"})`,
    );
    return false;
  }
}

/** The forms whose leads may go to the CRM: sales requests only (never the beta sign-up). */
export const CRM_FORMS: readonly FormKind[] = ["demo", "dpa"];

/** The landing's switch for the CRM hand-off (`CRM_HANDOFF=on`); off when unset. */
export const crmHandoffOn = (env: Record<string, string | undefined> = process.env): boolean =>
  ["on", "1", "true"].includes((env.CRM_HANDOFF ?? "").trim().toLowerCase());

/**
 * After a lead was emailed: hand it to the backend for the CRM (best effort, after the response;
 * never throws, never delays or fails the visitor's submission). Nothing is sent unless
 * `CRM_HANDOFF` is on and the form is a demo or DPA request.
 */
export async function handOffLead<K extends FormKind>(
  kind: K,
  values: FormValues<K>,
  id: string,
  clientIp: string,
  locale: Locale,
): Promise<void> {
  if (!crmHandoffOn() || !CRM_FORMS.includes(kind)) return;
  try {
    await persistLead(kind, values, id, clientIp, locale, true);
  } catch {
    // persistLead already catches network errors; nothing else may reach the visitor.
  }
}
