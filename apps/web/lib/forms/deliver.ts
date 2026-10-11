/**
 * Delivers a validated form submission to the team inbox by email: rendered with
 * `@academorix/emails`, sent through Resend's HTTP API.
 *
 * Secret: `ResendApiKey` (name only). A human sets it on the landing deployment (Worker
 * secret); nothing in this repo holds a value. Unset ⇒ nothing is sent: development logs a
 * redacted line and reports success, production reports the endpoint as unavailable.
 *
 * Public config (not secrets): `LEADS_TO` (team inbox), `LEADS_FROM` (verified sender).
 *
 * Logs never carry what the visitor typed — only the form kind, a short reference and the
 * outcome.
 */
import { renderEmail } from "@academorix/emails";

import type { FormKind, FormValues } from "./schemas";

const TO = process.env.LEADS_TO || "hello@academorix.com";
const FROM = process.env.LEADS_FROM || "Academorix <forms@academorix.com>";

export type DeliveryResult = "sent" | "skipped" | "unconfigured" | "failed";

const SUBJECT: Record<FormKind, string> = {
  demo: "Demo request",
  waitlist: "AI waitlist sign-up",
  dpa: "DPA request",
  beta: "Mobile beta sign-up",
};

function lines(kind: FormKind, v: FormValues<FormKind>): string {
  const rows: [string, unknown][] = Object.entries(v).filter(
    ([k]) => k !== "website" && k !== "consent",
  );
  const body = rows
    .map(([k, val]) => `${k}: ${Array.isArray(val) ? val.join(", ") : String(val ?? "")}`)
    .join("\n");
  return `${SUBJECT[kind]} from the website.\n\n${body}\n\nConsent to contact: yes`;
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

  const email = await renderEmail("announcement", {
    academy: { name: "Academorix" },
    title: `${SUBJECT[kind]} · ${ref}`,
    body: lines(kind, values),
    author: "academorix.com",
    url: "https://academorix.com",
    preferencesUrl: "https://academorix.com",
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
        subject: `${SUBJECT[kind]} · ${ref}`,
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
