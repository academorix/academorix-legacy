import { createHash } from "node:crypto";

import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";
import log from "encore.dev/log";

/*
 * Channel adapters. Each returns sent / failed / bounced / skipped — never throws for a provider
 * error, never logs an address, a token or a key (errors are redacted to a code).
 *
 * Secrets (names only — a human sets each value per environment):
 *   ResendApiKey     email via Resend. Missing ⇒ the email is logged (redacted) and marked `skipped`.
 *   ExpoAccessToken  optional: Expo push with "enhanced security"; push works without it.
 * In `encore test` push is simulated (no network); email is skipped (no key).
 */

const resendApiKey = secret("ResendApiKey");
const expoAccessToken = secret("ExpoAccessToken");

function read(s: () => string): string | undefined {
  try {
    const v = s();
    return v ? v : undefined;
  } catch {
    return undefined;
  }
}

const isTest = () => appMeta().environment.type === "test";

export type SendOutcome =
  | { status: "sent"; providerRef: string }
  | { status: "failed" | "bounced" | "skipped"; error: string };

export const EMAIL_FROM = "Academorix <notifications@academorix.app>";

const redact = (s: string) => `…${createHash("sha256").update(s).digest("hex").slice(0, 8)}`;

export async function sendEmail(input: {
  to: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey: string;
}): Promise<SendOutcome> {
  const key = read(resendApiKey);
  if (!key) {
    log.info("email not sent: ResendApiKey is not set", {
      to: redact(input.to),
      subject: input.subject,
    });
    return { status: "skipped", error: "email provider not configured" };
  }
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
        "idempotency-key": input.idempotencyKey,
      },
      body: JSON.stringify({
        from: EMAIL_FROM,
        to: [input.to],
        subject: input.subject,
        html: input.html,
        text: input.text,
      }),
    });
    const body = (await r.json().catch(() => ({}))) as { id?: string; name?: string };
    if (r.ok && body.id) return { status: "sent", providerRef: body.id };
    const code = body.name ?? `http_${r.status}`;
    // 422 validation (bad address) will never succeed: bounce instead of retrying.
    return { status: r.status === 422 ? "bounced" : "failed", error: `resend:${code}` };
  } catch {
    return { status: "failed", error: "resend:network" };
  }
}

export async function sendPush(input: {
  tokens: string[];
  title: string;
  body: string;
  data: Record<string, string | number | boolean | null>;
}): Promise<SendOutcome & { deadTokens: string[] }> {
  if (input.tokens.length === 0)
    return { status: "skipped", error: "no registered device", deadTokens: [] };
  if (isTest())
    return {
      status: "sent",
      providerRef: `expo_fake_${createHash("sha256").update(input.tokens.join()).digest("hex").slice(0, 12)}`,
      deadTokens: [],
    };
  const token = read(expoAccessToken);
  try {
    const r = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(
        input.tokens.map((to) => ({
          to,
          title: input.title,
          body: input.body,
          data: input.data,
          sound: "default",
        })),
      ),
    });
    const json = (await r.json().catch(() => ({}))) as {
      data?: { status: string; id?: string; details?: { error?: string } }[];
    };
    const tickets = json.data ?? [];
    const dead = input.tokens.filter(
      (_, i) => tickets[i]?.details?.error === "DeviceNotRegistered",
    );
    const ok = tickets.find((t) => t.status === "ok" && t.id);
    if (ok) return { status: "sent", providerRef: ok.id!, deadTokens: dead };
    if (dead.length === input.tokens.length)
      return { status: "bounced", error: "expo:DeviceNotRegistered", deadTokens: dead };
    return {
      status: "failed",
      error: `expo:${tickets[0]?.details?.error ?? `http_${r.status}`}`,
      deadTokens: dead,
    };
  } catch {
    return { status: "failed", error: "expo:network", deadTokens: [] };
  }
}

/** SMS / WhatsApp: not available yet (CHANNEL_INFO marks them unavailable) — a stub that skips. */
export async function sendStub(channel: "sms" | "whatsapp"): Promise<SendOutcome> {
  return { status: "skipped", error: `${channel} is not available yet` };
}
