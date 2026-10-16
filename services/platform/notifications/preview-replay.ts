import { createHash } from "node:crypto";

import { signStripePayload } from "@academorix/backend-kit/stripe-signature";

import { PREVIEW_VALUES } from "../../lib/fakes";
import { svixSignature } from "./email-webhooks";
import { whatsappSignature } from "./providers/whatsapp";
import { twilioSignature } from "./providers/twilio";

/*
 * Recorded provider callbacks, replayable in a PR preview (docs/plans/provider-fakes.md) — like
 * `stripe trigger`: each fixture builds the provider's own request for a real public webhook
 * route and signs it with the preview's fixed test secret (lib/fakes/preview.ts). The route's own
 * verification code runs unchanged; production never accepts these signatures because only a
 * preview resolves those secrets. Payloads hold fake data only (ids the caller names, fixed test
 * values, no real number, address or token).
 *
 * `build` is pure (clock and base URL passed in), so the signing is proven in tests.
 */

export type ReplayParams = Readonly<Record<string, string | number | undefined>>;

export interface ReplayRequest {
  /** The public path on this API (the real webhook route). */
  path: string;
  headers: Record<string, string>;
  body: string;
}

export interface ReplayContext {
  /** This environment's public API origin (Twilio signs the full URL). */
  apiBaseUrl: string;
  now: Date;
}

export interface ReplayParamSpec {
  name: string;
  required: boolean;
  description: string;
}

export interface ReplayFixture {
  id: string;
  summary: string;
  params: readonly ReplayParamSpec[];
  build(p: ReplayParams, ctx: ReplayContext): ReplayRequest;
}

const req = (name: string, description: string): ReplayParamSpec => ({
  name,
  required: true,
  description,
});
const opt = (name: string, description: string): ReplayParamSpec => ({
  name,
  required: false,
  description,
});

export class ReplayParamError extends Error {}

const need = (p: ReplayParams, name: string): string => {
  const v = p[name];
  if (v === undefined || String(v) === "") throw new ReplayParamError(`${name} is required`);
  return String(v);
};
const text = (p: ReplayParams, name: string, fallback: string): string =>
  p[name] === undefined || String(p[name]) === "" ? fallback : String(p[name]);
const needInt = (p: ReplayParams, name: string): number => {
  const n = Number(need(p, name));
  if (!Number.isInteger(n)) throw new ReplayParamError(`${name} must be a whole number`);
  return n;
};
const int = (p: ReplayParams, name: string, fallback: number): number => {
  if (p[name] === undefined || String(p[name]) === "") return fallback;
  const n = Number(p[name]);
  if (!Number.isInteger(n)) throw new ReplayParamError(`${name} must be a whole number`);
  return n;
};

const digest = (...parts: string[]) =>
  createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 24);
const seconds = (d: Date) => Math.floor(d.getTime() / 1000);

// --- Stripe -------------------------------------------------------------------------------------

const stripeParams = [
  req("paymentIntentId", "the PaymentIntent to settle (`pi_…`, from the checkout the app started)"),
  opt("accountId", "the academy's connected account (`acct_…`): sends it to the Connect endpoint"),
  opt("amountMinor", "amount in integer minor units (default: the intent's own amount)"),
  opt("currency", "ISO currency, default aed"),
  opt("invoiceId", "metadata.invoice_id for a platform-account intent"),
  opt("tenantId", "metadata.tenant_id (`ten_…`) for a platform-account intent"),
  opt("eventId", "the Stripe event id; the default is stable, so a second replay is a no-op"),
];

function stripeRequest(
  type: string,
  object: Record<string, unknown>,
  p: ReplayParams,
  c: ReplayContext,
) {
  const account = p.accountId === undefined || p.accountId === "" ? undefined : String(p.accountId);
  const id = text(p, "eventId", `evt_preview_${digest(type, String(object.id))}`);
  const body = JSON.stringify({
    id,
    object: "event",
    type,
    created: seconds(c.now),
    livemode: false,
    ...(account ? { account } : {}),
    data: { object },
  });
  return {
    path: account ? "/webhooks/stripe/connect" : "/webhooks/stripe",
    headers: {
      "content-type": "application/json",
      "stripe-signature": signStripePayload(
        body,
        account ? PREVIEW_VALUES.stripeConnectWebhook : PREVIEW_VALUES.stripeWebhook,
        c.now,
      ),
    },
    body,
  };
}

const stripePaymentSucceeded: ReplayFixture = {
  id: "stripe.payment_intent.succeeded",
  summary: "Stripe settles a card payment (payment_intent.succeeded)",
  params: stripeParams,
  build: (p, c) =>
    stripeRequest(
      "payment_intent.succeeded",
      {
        id: need(p, "paymentIntentId"),
        object: "payment_intent",
        ...(p.amountMinor !== undefined ? { amount: int(p, "amountMinor", 0) } : {}),
        currency: text(p, "currency", "aed"),
        status: "succeeded",
        metadata: {
          ...(p.invoiceId ? { invoice_id: String(p.invoiceId) } : {}),
          ...(p.tenantId ? { tenant_id: String(p.tenantId) } : {}),
        },
      },
      p,
      c,
    ),
};

const stripeAccountUpdated: ReplayFixture = {
  id: "stripe.account.updated",
  summary: "Stripe reports the academy's connected account fully onboarded (account.updated)",
  params: [
    req("accountId", "the connected account (`acct_…`) the academy started onboarding"),
    opt("eventId", "the Stripe event id (a new one per replay moves the state again)"),
  ],
  build: (p, c) =>
    stripeRequest(
      "account.updated",
      {
        id: need(p, "accountId"),
        object: "account",
        charges_enabled: true,
        payouts_enabled: true,
        details_submitted: true,
        requirements: { currently_due: [] },
      },
      p,
      c,
    ),
};

// --- WhatsApp (Meta) -----------------------------------------------------------------------------

function metaRequest(value: Record<string, unknown>): ReplayRequest {
  const body = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        id: "preview-waba",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: {
                display_phone_number: "000000000",
                phone_number_id: PREVIEW_VALUES.whatsappPhoneNumberId,
              },
              ...value,
            },
          },
        ],
      },
    ],
  });
  return {
    path: "/notifications/webhooks/whatsapp",
    headers: {
      "content-type": "application/json",
      "x-hub-signature-256": `sha256=${whatsappSignature(PREVIEW_VALUES.whatsappAppSecret, body)}`,
    },
    body,
  };
}

const whatsappStatus = (status: "delivered" | "read" | "failed"): ReplayFixture => ({
  id: `whatsapp.${status}`,
  summary: `Meta reports a WhatsApp message ${status}`,
  params: [
    req("messageId", "the message id (`providerRef` of the recorded inbox message)"),
    req("callbackData", "`<tenantId>:<deliveryId>` — the recorded message's `callbackData`"),
    ...(status === "failed"
      ? [opt("errorCode", "Meta error code, default 131026 (not on WhatsApp)")]
      : []),
  ],
  build: (p, c) =>
    metaRequest({
      statuses: [
        {
          id: need(p, "messageId"),
          status,
          timestamp: String(seconds(c.now)),
          biz_opaque_callback_data: need(p, "callbackData"),
          ...(status === "failed"
            ? { errors: [{ code: int(p, "errorCode", 131026), title: "preview failure" }] }
            : {}),
        },
      ],
    }),
});

const whatsappInbound: ReplayFixture = {
  id: "whatsapp.inbound",
  summary:
    "A person writes to the academy's WhatsApp number (opens the 24-hour window; STOP / START)",
  params: [
    req("from", "the sender's number, digits only (a fake number)"),
    opt("text", "the message, default STOP"),
  ],
  build: (p, c) =>
    metaRequest({
      messages: [
        {
          from: need(p, "from").replace(/^\+/, ""),
          id: `wamid.preview.inbound.${digest(need(p, "from"), String(c.now.getTime()))}`,
          timestamp: String(seconds(c.now)),
          type: "text",
          text: { body: text(p, "text", "STOP") },
        },
      ],
    }),
};

// --- SMS (Twilio) --------------------------------------------------------------------------------

const twilioStatus = (status: "delivered" | "failed"): ReplayFixture => ({
  id: `twilio.${status}`,
  summary: `Twilio reports an SMS ${status === "failed" ? "undelivered" : "delivered"}`,
  params: [
    req("tenantId", "the academy (`ten_…`) whose SMS provider is Twilio"),
    req("messageSid", "the message id (`providerRef` of the recorded inbox message)"),
    opt("segments", "billable segments, default 1"),
  ],
  build: (p, c) => {
    const path = `/notifications/webhooks/sms/twilio/${encodeURIComponent(need(p, "tenantId"))}`;
    const params = new URLSearchParams({
      MessageSid: need(p, "messageSid"),
      MessageStatus: status === "failed" ? "undelivered" : "delivered",
      NumSegments: String(int(p, "segments", 1)),
    });
    return {
      path,
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "x-twilio-signature": twilioSignature(
          PREVIEW_VALUES.twilioAuthToken,
          `${c.apiBaseUrl}${path}`,
          params,
        ),
      },
      body: params.toString(),
    };
  },
});

// --- Email (Resend, Svix-signed) ----------------------------------------------------------------

const resendEvent = (kind: "delivered" | "bounced"): ReplayFixture => ({
  id: `resend.${kind}`,
  summary: `Resend reports an email ${kind === "bounced" ? "hard-bounced" : "delivered"}`,
  params: [
    req("emailId", "the email id (`providerRef` of the recorded inbox message)"),
    req("tenantId", "the academy (`ten_…`)"),
    req("deliveryId", "the delivery id the email was tagged with"),
    opt("to", "the recipient address (a fake one)"),
  ],
  build: (p, c) => {
    const body = JSON.stringify({
      type: kind === "bounced" ? "email.bounced" : "email.delivered",
      created_at: c.now.toISOString(),
      data: {
        email_id: need(p, "emailId"),
        to: [text(p, "to", "guardian@preview.invalid")],
        tags: { tenant: need(p, "tenantId"), delivery: need(p, "deliveryId") },
        ...(kind === "bounced" ? { bounce: { type: "Permanent" } } : {}),
      },
    });
    const id = `msg_preview_${digest(need(p, "emailId"), kind)}`;
    const ts = String(seconds(c.now));
    return {
      path: "/notifications/webhooks/resend",
      headers: {
        "content-type": "application/json",
        "svix-id": id,
        "svix-timestamp": ts,
        "svix-signature": `v1,${svixSignature(PREVIEW_VALUES.resendWebhook, id, ts, body)}`,
      },
      body,
    };
  },
});

// --- Footbar (unsigned: the path token is the credential) ---------------------------------------

const footbarSession: ReplayFixture = {
  id: "footbar.session.create",
  summary: "Footbar uploads a new session for a connected athlete",
  params: [
    req("userId", "the athlete's Footbar user id (number, from the connection)"),
    req("sessionId", "the Footbar session id (number)"),
    opt("aspect", "create (default), update or destroy"),
  ],
  build: (p, c) => ({
    path: `/integrations/footbar/webhook/${encodeURIComponent(PREVIEW_VALUES.footbarWebhookToken)}`,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      object_type: "session",
      object_id: needInt(p, "sessionId"),
      aspect_type: text(p, "aspect", "create"),
      user_id: needInt(p, "userId"),
      event_time: c.now.toISOString(),
    }),
  }),
};

export const REPLAY_FIXTURES: readonly ReplayFixture[] = [
  stripePaymentSucceeded,
  stripeAccountUpdated,
  whatsappStatus("delivered"),
  whatsappStatus("read"),
  whatsappStatus("failed"),
  whatsappInbound,
  twilioStatus("delivered"),
  twilioStatus("failed"),
  resendEvent("delivered"),
  resendEvent("bounced"),
  footbarSession,
];

export const replayFixture = (id: string): ReplayFixture | undefined =>
  REPLAY_FIXTURES.find((f) => f.id === id);
