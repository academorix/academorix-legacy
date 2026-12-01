/**
 * Fallback when the form email could not be sent (Resend down, or `ResendApiKey` unset): the
 * submission goes to the backend (`POST /public/marketing/website-leads`), which keeps it and
 * retries the email until the team inbox has it — so a visitor's request is never lost.
 *
 * CRM hand-off (`handOffLead`): while the landing's own switch `CRM_HANDOFF` is on, a demo, DPA or
 * Enterprise lead the landing DID email goes to the same endpoint after the response, marked
 * `emailed: true`, with the edge proof, so the backend can pass it to the Twenty CRM (platform flag
 * `marketing.crm.twenty`, which also needs Twenty's keys: the owner's). It is never emailed or
 * acknowledged twice. The default reads the app environment (`ACADEMORIX_APP_ENV`), never a
 * region: ON in production (the owner's rule, 20 Nov: every feature is on from day 1) and off in
 * staging and development, so their test leads never reach the sales CRM; `CRM_HANDOFF` set to on
 * or off overrides the default in either direction. The hand-off sends nothing new: the same request
 * as the backend fallback, and the backend passes a lead on only with the edge proof and while
 * `marketing.crm.twenty` is on (off by default in every environment).
 *
 * The API origin is `ACADEMORIX_API_URL` (as for share links). Only what the visitor typed, the
 * form kind, a reference, the page's language and their IP (for the backend's rate limit) leave
 * this server.
 */
import { resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";
import { ENTERPRISE_ACADEMIES, ENTERPRISE_ROLES } from "@academorix/forms/schemas";

import type { Locale } from "../i18n/locale.function";
import { HONEYPOT, type FormKind, type FormValues } from "./schemas.function";

/** The values as `name: value` rows (lists joined), without the honeypot and consent. */
export function leadFields(values: Record<string, unknown>): { name: string; value: string }[] {
  return Object.entries(values)
    .filter(([k, v]) => k !== HONEYPOT && k !== "consent" && v !== undefined && v !== null)
    .map(([name, v]) => ({
      name,
      value: (Array.isArray(v) ? v.join(", ") : String(v)).slice(0, 2000),
    }));
}

/** The lead kinds the backend takes (`services/academorix/comms/marketing` `LeadKind`, less the AI waitlist). */
export type BackendLeadKind = "demo" | "dpa" | "beta";

/**
 * Forms the backend has no lead kind for: the contact message (free text, often not a sales
 * lead), the newsletter sign-up (a marketing opt-in, whose list is the owner's to choose) and the
 * Oversight briefing request (an official's request, answered by a person: nothing of it goes to the
 * CRM). They are emailed to the team inbox only; when that email fails, the visitor is told so and nothing is
 * kept anywhere else.
 */
export const EMAIL_ONLY_FORMS: readonly FormKind[] = ["contact", "newsletter", "oversight"];

const label = (xs: readonly { id: string; label: string }[], id: unknown) =>
  xs.find((x) => x.id === id)?.label ?? String(id ?? "");

/**
 * What the backend receives for a form: its lead kind and the values to send as fields.
 *
 * The backend has no Enterprise lead kind (`LeadKind = "demo" | "waitlist" | "dpa" | "beta"`), so
 * an Enterprise enquiry goes as a `demo` lead in the demo lead's own fields: `form` marks it
 * ("Enterprise enquiry", for the team inbox when the backend emails it), `academy` carries the
 * organization, `role` the role and `size` the number of academies (both in words, the CRM's job
 * title and lead detail), `plan` is `enterprise` (the CRM names the opportunity "… enterprise
 * plan"). The free-text `message` travels exactly as a demo's does: in the fields, so the
 * backend's fallback email to the team has it, and never into the CRM (its allow-list,
 * `CRM_LEAD_FIELDS`, has no message). Pure.
 */
export function backendLead<K extends FormKind>(
  kind: K,
  values: FormValues<K>,
): { kind: BackendLeadKind; values: Record<string, unknown> } | null {
  if (EMAIL_ONLY_FORMS.includes(kind)) return null;
  if (kind !== "enterprise") return { kind: kind as BackendLeadKind, values };
  const v = values as FormValues<"enterprise">;
  return {
    kind: "demo",
    values: {
      form: "Enterprise enquiry",
      name: v.name,
      email: v.email,
      academy: v.organization,
      role: label(ENTERPRISE_ROLES, v.role),
      size: label(ENTERPRISE_ACADEMIES, v.academies),
      plan: "enterprise",
      message: v.message,
      consent: v.consent,
    },
  };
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
  const lead = backendLead(kind, values);
  if (!lead) {
    if (!emailed) console.error(`[forms] ${kind} ${ref}: the backend keeps no ${kind} submissions`);
    return false;
  }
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
        kind: lead.kind,
        ref: id,
        email: values.email,
        locale,
        fields: leadFields(lead.values),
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

/**
 * The forms whose leads may go to the CRM: sales requests only (never the beta sign-up, the
 * contact message or the newsletter sign-up). An Enterprise enquiry goes as a demo lead
 * (`backendLead`).
 */
export const CRM_FORMS: readonly FormKind[] = ["demo", "dpa", "enterprise"];

/**
 * The landing's switch for the CRM hand-off: `CRM_HANDOFF` on (`on`, `1`, `true`) or off (anything else
 * that is set) when it is set; when it is unset or empty, ON when `ACADEMORIX_APP_ENV` resolves to
 * production and off in every other environment.
 */
export const crmHandoffOn = (env: Record<string, string | undefined> = process.env): boolean => {
  const set = (env.CRM_HANDOFF ?? "").trim().toLowerCase();
  if (set) return ["on", "1", "true"].includes(set);
  return resolveAppEnv(env.ACADEMORIX_APP_ENV) === "production";
};

/**
 * After a lead was emailed: hand it to the backend for the CRM (best effort, after the response;
 * never throws, never delays or fails the visitor's submission). Nothing is sent unless
 * `CRM_HANDOFF` is on and the form is a demo, DPA or Enterprise request.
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
