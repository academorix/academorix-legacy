import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import type { APIRequestContext } from "@playwright/test";

import { PREVIEW_API_URL } from "./env";
import {
  PREVIEW_SIGNING,
  stripeSignature,
  svixHeaders,
  twilioSignature,
  whatsappSignature,
} from "./signing";

/*
 * Webhook replay (row 14.25, provider-fakes brief §2): recorded provider callbacks — fake data
 * only — in apps/academorix/journeys/src/__tests__/preview/webhooks/*.json, filled with this run's ids and posted to the REAL
 * webhook routes of a preview with a valid signature, like `stripe trigger`. The preview verifies
 * them through the same signature code as production, against the fixed PREVIEW_SIGNING values.
 * `tamper: true` signs with a wrong secret: the route must refuse it.
 */

export type Fixture =
  | "stripe-payment-intent-succeeded"
  | "whatsapp-delivered"
  | "whatsapp-read"
  | "twilio-failed"
  | "resend-bounced"
  | "footbar-session-create";

/** `{{name}}` placeholders in every string of the fixture, replaced by `vars`. */
export function fill(fixture: Fixture, vars: Record<string, string>): unknown {
  const raw = readFileSync(new URL(`../webhooks/${fixture}.json`, import.meta.url), "utf8");
  const walk = (v: unknown): unknown => {
    if (typeof v === "string")
      return v.replace(/\{\{(\w+)\}\}/g, (_, k: string) => {
        const value = vars[k];
        if (value === undefined) throw new Error(`${fixture}: no value for {{${k}}}`);
        return value;
      });
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object")
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(JSON.parse(raw));
}

export interface Replayed {
  status: number;
  body: string;
}

async function post(
  ctx: APIRequestContext,
  path: string,
  body: string,
  headers: Record<string, string>,
): Promise<Replayed> {
  const res = await ctx.post(path, { data: body, headers, failOnStatusCode: false });
  return { status: res.status(), body: await res.text() };
}

const WRONG = "not-the-preview-signing-value";

/** Stripe → `POST /webhooks/stripe` (Stripe-Signature). */
export function replayStripe(
  ctx: APIRequestContext,
  vars: Record<string, string>,
  opts: { tamper?: boolean } = {},
) {
  const body = JSON.stringify(fill("stripe-payment-intent-succeeded", vars));
  const secret = opts.tamper ? WRONG : PREVIEW_SIGNING.stripeWebhook;
  return post(ctx, "/webhooks/stripe", body, {
    "content-type": "application/json",
    "stripe-signature": stripeSignature(body, secret),
  });
}

/** Meta → `POST /notifications/webhooks/whatsapp` (X-Hub-Signature-256). */
export function replayWhatsApp(
  ctx: APIRequestContext,
  fixture: "whatsapp-delivered" | "whatsapp-read",
  vars: Record<string, string>,
  opts: { tamper?: boolean } = {},
) {
  const body = JSON.stringify(fill(fixture, vars));
  const secret = opts.tamper ? WRONG : PREVIEW_SIGNING.whatsappAppSecret;
  return post(ctx, "/notifications/webhooks/whatsapp", body, {
    "content-type": "application/json",
    "x-hub-signature-256": whatsappSignature(body, secret),
  });
}

/**
 * Twilio → `POST /notifications/webhooks/sms/twilio/:tenantId` (X-Twilio-Signature over the full
 * public URL + the sorted form fields). The academy must use Twilio on the managed account.
 */
export function replayTwilio(
  ctx: APIRequestContext,
  tenantId: string,
  vars: Record<string, string>,
  opts: { tamper?: boolean } = {},
) {
  const fields = fill("twilio-failed", vars) as Record<string, string>;
  const form = new URLSearchParams(fields);
  const path = `/notifications/webhooks/sms/twilio/${encodeURIComponent(tenantId)}`;
  const token = opts.tamper ? WRONG : PREVIEW_SIGNING.twilioAuthToken;
  return post(ctx, path, form.toString(), {
    "content-type": "application/x-www-form-urlencoded",
    "x-twilio-signature": twilioSignature(`${PREVIEW_API_URL}${path}`, form, token),
  });
}

/** Resend (Svix) → `POST /notifications/webhooks/resend`. */
export function replayResend(
  ctx: APIRequestContext,
  vars: Record<string, string>,
  opts: { tamper?: boolean } = {},
) {
  const body = JSON.stringify(fill("resend-bounced", vars));
  const secret = opts.tamper ? `whsec_${Buffer.from(WRONG).toString("base64")}` : undefined;
  return post(ctx, "/notifications/webhooks/resend", body, {
    "content-type": "application/json",
    ...svixHeaders(body, `msg_${randomUUID()}`, secret),
  });
}

/** Footbar → `POST /integrations/footbar/webhook/:token` (unsigned; the path token is the check). */
export function replayFootbar(
  ctx: APIRequestContext,
  vars: Record<string, string>,
  opts: { tamper?: boolean } = {},
) {
  const body = JSON.stringify(fill("footbar-session-create", vars));
  const token = opts.tamper ? WRONG : PREVIEW_SIGNING.footbarPathToken;
  return post(ctx, `/integrations/footbar/webhook/${encodeURIComponent(token)}`, body, {
    "content-type": "application/json",
  });
}
