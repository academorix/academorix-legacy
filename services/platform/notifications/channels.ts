import { createHash } from "node:crypto";

import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";
import { readAppSecret } from "../../lib/secrets";
import { error, info } from "encore.dev/log";

import { assertFakesAllowed, fakeProviders } from "../../lib/provider-mode";
import { pushRecipient } from "./providers/preview";
import { outboxTenant, recordOutbox } from "./test-outbox";
import { isWebPushToken, parseWebPushToken, sendWebPush } from "./web-push";
import { isDemoWorldAddress } from "../../lib/seed/demo-accounts";
import { reviewSeedAllowed } from "../../lib/seed/policy";

/*
 * Channel adapters. Each returns sent / failed / bounced / skipped — never throws for a provider
 * error, never logs an address, a token or a key (errors are redacted to a code).
 *
 * Secrets (names only — a human sets each value per environment):
 *   ResendApiKey     email via Resend. Missing ⇒ local dev hands it to Mailpit (localhost:8025)
 *                    and `encore test` marks it `skipped`; in any cloud environment a missing key
 *                    is an outage: `log.error` (the alert) and the delivery `failed: not configured`
 *                    (retried on the normal policy, so it goes out once a human sets the key).
 *   ExpoAccessToken  optional: Expo push with "enhanced security"; push works without it.
 *   WebPushVapidPrivateKey  browser push to the console PWA (web-push.ts). Missing ⇒ web devices
 *                    are `skipped: web push not configured`; Expo devices are unaffected.
 * In `encore test` push is simulated (no network); email is skipped (no key).
 */

const resendApiKey = secret("ResendApiKey");
const expoAccessToken = secret("ExpoAccessToken");
const webPushVapidPrivateKey = secret("WebPushVapidPrivateKey");

const isTest = () => appMeta().environment.type === "test";

export type SendOutcome =
  | { status: "sent"; providerRef: string }
  | { status: "failed" | "bounced" | "skipped"; error: string };

export const EMAIL_FROM = "Academorix <notifications@academorix.com>";

/** "Elite Academy via Academorix <notifications@academorix.com>" — the name stripped of address syntax. */
export function fromWithName(name: string): string {
  const clean = name
    .replace(/[<>"\r\n@]/g, "")
    .trim()
    .slice(0, 60);
  return clean ? `${clean} via Academorix <notifications@academorix.com>` : EMAIL_FROM;
}

const redact = (s: string) => `…${createHash("sha256").update(s).digest("hex").slice(0, 8)}`;

export interface EmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey: string;
  /** Display name shown before the address (marketing: the academy's from-name). */
  fromName?: string | null;
  replyTo?: string | null;
  /** Blind copies (finance e-mails: the academy's accounts team). */
  bcc?: string[];
  /** Extra headers, e.g. `List-Unsubscribe` on marketing mail (spec 048). */
  headers?: Record<string, string>;
  /**
   * Resend tags, echoed back on its webhooks (`email-webhooks.ts`): `tenant` + `delivery` let a
   * delivered / opened / bounced event find its delivery row. Values: [A-Za-z0-9_-] only.
   */
  tags?: Record<string, string>;
  /** Resend attachments: `content` is base64 (e.g. the `.ics` of a session). */
  attachments?: { filename: string; content: string; content_type?: string }[];
}

type EmailSender = (input: EmailInput) => Promise<SendOutcome>;
let emailOverride: EmailSender | null = null;

/**
 * The test seam (provider-fakes brief): `fakeEmail()` records instead of calling Resend. Refuses
 * outside `encore test` and previews.
 */
export function overrideEmailSender(impl: EmailSender | null) {
  if (impl) assertFakesAllowed("overrideEmailSender");
  emailOverride = impl;
}

/**
 * A preview's fake Resend (services/lib/provider-mode.ts): the email is stored in the recorded
 * inbox under its academy (the `tenant` tag every pipeline email carries; none for account
 * emails) and its inbox id is the provider ref, so a replayed Resend event finds the delivery.
 */
async function recordEmail(input: EmailInput): Promise<SendOutcome> {
  try {
    const id = await recordOutbox(outboxTenant(input.tags?.tenant), {
      provider: "resend",
      channel: "email",
      recipient: input.to,
      body: input.text,
      metadata: {
        subject: input.subject,
        fromName: input.fromName ?? null,
        idempotencyKey: input.idempotencyKey,
        attachments: input.attachments?.length ?? 0,
      },
    });
    return { status: "sent", providerRef: id };
  } catch {
    // Like a provider outage: retried on the normal policy, never thrown at the caller.
    return { status: "failed", error: "outbox:unavailable" };
  }
}

export async function sendEmail(input: EmailInput): Promise<SendOutcome> {
  if (emailOverride) return emailOverride(input);
  if (fakeProviders()) return recordEmail(input);
  const key = readAppSecret(resendApiKey);
  if (!key) {
    // Local dev without a key: hand the email to the Mailpit container instead, so it can be
    // read at http://localhost:8025 (never in `encore test`, never in a cloud environment).
    const local = await sendToMailpit(input);
    if (local) return local;
    return missingKeyOutcome(appMeta().environment, input.subject, redact(input.to));
  }
  // The demo world (local, development, staging — owner decision 2026-10-04) uses fictional
  // addresses: never hand those to the real provider. Production holds only the App Store
  // review academy, whose people (other than its two sign-in accounts) are at review.example.com.
  if (reviewSeedAllowed(appMeta().environment) && isDemoWorldAddress(input.to)) {
    info("email not sent: demo-world address", {
      to: redact(input.to),
      subject: input.subject,
    });
    return { status: "skipped", error: "demo-world address" };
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
        from: input.fromName ? fromWithName(input.fromName) : EMAIL_FROM,
        to: [input.to],
        subject: input.subject,
        html: input.html,
        text: input.text,
        ...(input.replyTo ? { reply_to: input.replyTo } : {}),
        ...(input.bcc?.length ? { bcc: input.bcc } : {}),
        ...(input.headers ? { headers: input.headers } : {}),
        ...(input.attachments?.length ? { attachments: input.attachments } : {}),
        ...(input.tags
          ? {
              tags: Object.entries(input.tags).map(([name, value]) => ({
                name,
                value: value.replace(/[^A-Za-z0-9_-]/g, "_"),
              })),
            }
          : {}),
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

/**
 * No `ResendApiKey`: on a developer's machine or in `encore test` the email is `skipped` (logged,
 * redacted); in a cloud environment it is an outage — `log.error` (alerting watches error logs)
 * and `failed`, so the delivery log shows "not configured" and the retry policy sends it once a
 * human sets the key. Exported for tests (they run without the key).
 */
export function missingKeyOutcome(
  env: { type: string; cloud: string },
  subject: string,
  to: string,
): SendOutcome {
  if (env.cloud === "local" || env.type === "test") {
    info("email not sent: ResendApiKey is not set", { to, subject });
    return { status: "skipped", error: "email provider not configured" };
  }
  error("email not sent: ResendApiKey is not set in this environment", { to, subject });
  return { status: "failed", error: "not configured: ResendApiKey is not set" };
}

/**
 * Local development only: Mailpit's HTTP send API (the `academorix-mailpit` container; override
 * the base with MAILPIT_URL). Returns null — fall through to "skipped" — when not on Encore's
 * local cloud, inside `encore test`, or when Mailpit isn't running.
 */
async function sendToMailpit(input: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<SendOutcome | null> {
  const env = appMeta().environment;
  if (env.cloud !== "local" || env.type === "test") return null;
  const base = (process.env.MAILPIT_URL || "http://localhost:8025").replace(/\/$/, "");
  try {
    const r = await fetch(`${base}/api/v1/send`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(3000),
      body: JSON.stringify({
        From: { Email: "notifications@academorix.com", Name: "Academorix" },
        To: [{ Email: input.to }],
        Subject: input.subject,
        HTML: input.html,
        Text: input.text,
      }),
    });
    const body = (await r.json().catch(() => ({}))) as { ID?: string };
    if (!r.ok || !body.ID) return null;
    info("email delivered to local Mailpit (no ResendApiKey)", { subject: input.subject });
    return { status: "sent", providerRef: `mailpit:${body.ID}` };
  } catch {
    return null;
  }
}

type PushInput = {
  tokens: string[];
  title: string;
  body: string;
  data: Record<string, string | number | boolean | null>;
  /** Spec 057 V.18: the academy (short) name, only for a member of 2+ academies; null = none. */
  academyLabel?: string | null;
  /** Token → device platform ("ios" | "android" | "web"); needed only with `academyLabel`. */
  platforms?: Record<string, string>;
  /** Whose push this is: a preview files it in that academy's recorded inbox under the user. */
  inbox?: { tenantId: string; userId: string };
};

/**
 * Spec 057 V.18: iOS shows the academy in the subtitle; Android and the browser get the title
 * prefixed "<Short name> · ". No label = the title as written.
 */
export function brandPush(
  title: string,
  label: string | null | undefined,
  platform: string | undefined,
): { title: string; subtitle?: string } {
  const name = label?.trim();
  if (!name) return { title };
  if (platform === "ios") return { title, subtitle: name };
  return { title: `${name} · ${title}` };
}
type PushOutcome = SendOutcome & { deadTokens: string[] };

/** Push to every device of a recipient: Expo tokens via Expo, browser subscriptions via Web Push. */
export async function sendPush(input: PushInput): Promise<PushOutcome> {
  if (input.tokens.length === 0)
    return { status: "skipped", error: "no registered device", deadTokens: [] };
  if (fakeProviders()) {
    // A preview records the push (title + body) instead of reaching Expo or a browser.
    try {
      const id = await recordOutbox(outboxTenant(input.inbox?.tenantId), {
        provider: "expo",
        channel: "push",
        recipient: input.inbox?.userId ?? pushRecipient(input.tokens),
        body: `${input.title}\n${input.body}`,
        metadata: { devices: input.tokens.length, academyLabel: input.academyLabel ?? null },
      });
      return { status: "sent", providerRef: id, deadTokens: [] };
    } catch {
      return { status: "failed", error: "outbox:unavailable", deadTokens: [] };
    }
  }
  if (isTest())
    return {
      status: "sent",
      providerRef: `expo_fake_${createHash("sha256").update(input.tokens.join()).digest("hex").slice(0, 12)}`,
      deadTokens: [],
    };
  const web = input.tokens.filter(isWebPushToken);
  const expo = input.tokens.filter((t) => !isWebPushToken(t));
  const outs = await Promise.all([
    ...(expo.length ? [sendExpoPush({ ...input, tokens: expo })] : []),
    ...(web.length ? [sendBrowserPush({ ...input, tokens: web })] : []),
  ]);
  return mergePushOutcomes(outs);
}

/** One outcome for a recipient: sent if any channel sent, bounced if every one bounced. */
export function mergePushOutcomes(outs: PushOutcome[]): PushOutcome {
  const deadTokens = outs.flatMap((o) => o.deadTokens);
  const sent = outs.find((o) => o.status === "sent");
  if (sent) return { ...sent, deadTokens };
  const first = outs.find((o) => o.status !== "bounced") ?? outs[0]!;
  return { ...first, deadTokens } as PushOutcome;
}

async function sendBrowserPush(input: PushInput): Promise<PushOutcome> {
  const key = readAppSecret(webPushVapidPrivateKey);
  if (!key) return { status: "skipped", error: "web push not configured", deadTokens: [] };
  const payload = {
    title: brandPush(input.title, input.academyLabel, "web").title,
    body: input.body,
    data: input.data,
  };
  const dead: string[] = [];
  let sent = 0;
  let lastError = "webpush:invalid_subscription";
  for (const token of input.tokens) {
    const sub = parseWebPushToken(token);
    if (!sub) {
      dead.push(token);
      continue;
    }
    try {
      const r = await sendWebPush(sub, payload, key, "mailto:notifications@academorix.com");
      if (r.result === "sent") sent += 1;
      else if (r.result === "gone") dead.push(token);
      else lastError = `webpush:http_${r.status}`;
    } catch {
      lastError = "webpush:network";
    }
  }
  if (sent > 0) return { status: "sent", providerRef: `webpush:${sent}`, deadTokens: dead };
  if (dead.length === input.tokens.length)
    return { status: "bounced", error: "webpush:gone", deadTokens: dead };
  return { status: "failed", error: lastError, deadTokens: dead };
}

async function sendExpoPush(input: PushInput): Promise<PushOutcome> {
  const token = readAppSecret(expoAccessToken);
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
          ...brandPush(input.title, input.academyLabel, input.platforms?.[to]),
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
