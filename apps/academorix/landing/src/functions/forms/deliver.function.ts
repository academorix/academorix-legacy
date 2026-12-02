/**
 * Delivers a validated form submission to the team inbox by email: rendered with
 * `@academorix/emails`, sent through Resend's HTTP API.
 *
 * Secret: `ResendApiKey` (name only). A human sets it on the landing deployment (Worker
 * secret); nothing in this repo holds a value. Unset ⇒ nothing is sent: development logs a
 * redacted line and reports success, production reports the endpoint as unavailable.
 *
 * Public config (not secrets): `LEADS_TO` (team inbox), `LEADS_FROM` (verified sender),
 * `LEADS_REPLY_TO` (where a visitor's reply to the acknowledgement goes; default `LEADS_TO`).
 *
 * Logs never carry what the visitor typed — only the form kind, a short reference and the
 * outcome.
 */
import { renderEmail } from "@academorix/emails";

import type { Locale } from "../i18n/locale.function";
import { buildAcknowledgement } from "./acknowledge.function";
import type { FormKind, FormValues } from "./schemas.function";

const TO = process.env.LEADS_TO || "hello@academorix.com";
const FROM = process.env.LEADS_FROM || "Academorix <forms@academorix.com>";
const REPLY_TO = process.env.LEADS_REPLY_TO || TO;

export type DeliveryResult = "sent" | "skipped" | "unconfigured" | "failed";

const SUBJECT: Record<FormKind, string> = {
  demo: "Demo request",
  dpa: "DPA request",
  beta: "App beta / desktop notify sign-up",
  enterprise: "Enterprise enquiry",
  contact: "Contact message",
  newsletter: "Newsletter sign-up",
  oversight: "Oversight briefing request",
};

/** The visitor's fields as label/value rows (honeypot and consent flag dropped). */
function fields(v: FormValues<FormKind>): { name: string; value: string }[] {
  return Object.entries(v)
    .filter(([k, val]) => k !== "website" && k !== "consent" && val !== undefined && val !== null)
    .map(([name, val]) => ({
      name,
      value: Array.isArray(val) ? val.join(", ") : String(val ?? ""),
    }));
}

export async function deliver<K extends FormKind>(
  kind: K,
  values: FormValues<K>,
  ref: string,
): Promise<DeliveryResult> {
  const key = process.env.ResendApiKey;
  if (!key) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        `[forms] ${kind} ${ref}: accepted, not delivered (ResendApiKey unset in development)`,
      );
      return "skipped";
    }
    console.error(`[forms] ${kind} ${ref}: rejected, ResendApiKey is not configured`);
    return "unconfigured";
  }

  const email = await renderEmail("lead-received", {
    form: SUBJECT[kind],
    reference: ref,
    fields: fields(values),
    replyTo: values.email,
  });

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        // Resend dedupes a retried request with the same key for 24h.
        "Idempotency-Key": `${kind}-${ref}`,
      },
      body: JSON.stringify({
        from: FROM,
        to: [TO],
        reply_to: values.email,
        subject: email.subject,
        html: email.html,
        text: email.text,
        tags: [{ name: "form", value: kind }],
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error(`[forms] ${kind} ${ref}: Resend answered ${res.status}`);
      return "failed";
    }
    console.warn(`[forms] ${kind} ${ref}: sent`);
    return "sent";
  } catch (error) {
    console.error(
      `[forms] ${kind} ${ref}: send failed (${error instanceof Error ? error.name : "error"})`,
    );
    return "failed";
  }
}

/**
 * NL2: email the visitor one acknowledgement (`buildAcknowledgement`), through the same Resend
 * account and sender as the team email. Best effort: it never throws, and its outcome is logged as
 * a value-free code only (never the address). Replies go to `LEADS_REPLY_TO`, else the team inbox.
 */
export async function acknowledge<K extends FormKind>(
  kind: K,
  values: FormValues<K>,
  ref: string,
  locale: Locale,
): Promise<"sent" | "skipped" | "failed"> {
  const key = process.env.ResendApiKey;
  const ack = buildAcknowledgement(kind, values, ref, locale);
  if (!key || !ack) {
    console.warn(`[forms] ${kind} ${ref}: ack_skipped`);
    return "skipped";
  }
  try {
    const email = await renderEmail(ack.template, ack.props);
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "Idempotency-Key": ack.idempotencyKey,
      },
      body: JSON.stringify({
        from: FROM,
        to: [ack.to],
        reply_to: REPLY_TO,
        subject: email.subject,
        html: email.html,
        text: email.text,
        tags: [{ name: "form_ack", value: kind }],
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error(`[forms] ${kind} ${ref}: ack_failed_${res.status}`);
      return "failed";
    }
    console.warn(`[forms] ${kind} ${ref}: ack_sent`);
    return "sent";
  } catch (error) {
    console.error(
      `[forms] ${kind} ${ref}: ack_failed_${error instanceof Error ? error.name : "error"}`,
    );
    return "failed";
  }
}
