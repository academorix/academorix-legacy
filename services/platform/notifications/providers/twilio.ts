import { createHmac } from "node:crypto";

import { safeEqual } from "@academorix/backend-kit/token-crypto";
import {
  header,
  isE164,
  ProviderError,
  providerFetch,
  type ParsedWebhook,
  type SmsCredentials,
  type SmsDeliveryStatus,
  type SmsProvider,
  type WebhookRequest,
} from "./sms";

/*
 * Twilio Programmable Messaging. Credentials: `accountSid` + `authToken` (Basic auth). The
 * sender is a Messaging Service SID (`MG…`, recommended: sender pool + Advanced Opt-Out), an
 * E.164 number, or an alphanumeric sender ID where the destination country allows one.
 * Status callbacks and inbound messages are signed with `X-Twilio-Signature`:
 * base64(HMAC-SHA1(authToken, url + Σ sorted(key + value))).
 */

const API = "https://api.twilio.com/2010-04-01";

const basic = (c: SmsCredentials) =>
  `Basic ${Buffer.from(`${c.accountSid ?? ""}:${c.authToken ?? ""}`).toString("base64")}`;

function need(c: SmsCredentials) {
  if (!c.accountSid || !c.authToken) throw new ProviderError("AUTH", "twilio:missing_credentials");
}

function codeOf(status: number, body: { code?: number }): ProviderError {
  const pc = `twilio:${body.code ?? `http_${status}`}`;
  if (status === 401 || body.code === 20003 || body.code === 20404)
    return new ProviderError("AUTH", pc);
  if (status === 429 || body.code === 20429) return new ProviderError("RATE_LIMIT", pc);
  if (body.code === 21211 || body.code === 21614 || body.code === 21610)
    return new ProviderError("RECIPIENT_INVALID", pc);
  if (body.code === 21212 || body.code === 21606 || body.code === 21659 || body.code === 21705)
    return new ProviderError("SENDER_INVALID", pc);
  return new ProviderError("UNKNOWN", pc);
}

/** Twilio's own opt-out words (answered by Twilio itself — we never reply to these). */
const TWILIO_KEYWORDS = new Set([
  "stop",
  "stopall",
  "unsubscribe",
  "cancel",
  "end",
  "quit",
  "optout",
  "revoke",
]);

const STATUS: Record<string, SmsDeliveryStatus> = {
  sent: "sent",
  delivered: "delivered",
  read: "delivered",
  undelivered: "failed",
  failed: "failed",
};

/** Twilio's request signature (exported for tests). */
export function twilioSignature(authToken: string, url: string, params: URLSearchParams): string {
  const keys = [...new Set(params.keys())].sort();
  const data =
    url +
    keys
      .map((k) =>
        params
          .getAll(k)
          .map((v) => k + v)
          .join(""),
      )
      .join("");
  return createHmac("sha1", authToken).update(data, "utf8").digest("base64");
}

export const twilio: SmsProvider = {
  id: "twilio",
  credentialFields: [
    { name: "accountSid", label: "Account SID", secret: false },
    { name: "authToken", label: "Auth token", secret: true },
  ],

  validateSender(from) {
    return /^MG[0-9a-f]{32}$/i.test(from) || isE164(from) || /^[A-Za-z0-9 ]{1,11}$/.test(from);
  },

  async verifyCredentials(creds) {
    need(creds);
    const r = await providerFetch(`${API}/Accounts/${encodeURIComponent(creds.accountSid!)}.json`, {
      method: "GET",
      headers: { authorization: basic(creds) },
    });
    if (r.ok) return;
    throw codeOf(r.status, (await r.json().catch(() => ({}))) as { code?: number });
  },

  async send(input, creds) {
    need(creds);
    const form = new URLSearchParams({ To: input.to, Body: input.body });
    if (/^MG/i.test(input.from)) form.set("MessagingServiceSid", input.from);
    else form.set("From", input.from);
    if (input.statusCallbackUrl) form.set("StatusCallback", input.statusCallbackUrl);
    const r = await providerFetch(
      `${API}/Accounts/${encodeURIComponent(creds.accountSid!)}/Messages.json`,
      {
        method: "POST",
        headers: {
          authorization: basic(creds),
          "content-type": "application/x-www-form-urlencoded",
        },
        body: form.toString(),
      },
    );
    const body = (await r.json().catch(() => ({}))) as {
      sid?: string;
      num_segments?: string;
      code?: number;
      simulated?: boolean;
    };
    if (r.ok && body.simulated)
      return { providerMessageId: `SM_sim_${input.idempotencyKey.slice(-12)}`, units: 1 };
    if (r.ok && body.sid)
      return { providerMessageId: body.sid, units: Math.max(1, Number(body.num_segments ?? 1)) };
    throw codeOf(r.status, body);
  },

  verifyWebhook(req: WebhookRequest, creds) {
    const sig = header(req.headers, "x-twilio-signature");
    if (!sig || !creds.authToken) return false;
    const expected = twilioSignature(creds.authToken, req.url, new URLSearchParams(req.rawBody));
    return safeEqual(sig, expected);
  },

  parseWebhook(req): ParsedWebhook {
    const p = new URLSearchParams(req.rawBody);
    const sid = p.get("MessageSid") ?? p.get("SmsSid");
    const status = (p.get("MessageStatus") ?? p.get("SmsStatus") ?? "").toLowerCase();
    if (status === "received" || (!p.get("MessageStatus") && p.get("Body") !== null)) {
      const from = p.get("From");
      if (!from) return null;
      return { kind: "inbound", from, text: p.get("Body") ?? "" };
    }
    const mapped = STATUS[status];
    if (!sid || !mapped) return null;
    const units = p.get("NumSegments");
    return {
      kind: "status",
      providerMessageId: sid,
      status: mapped,
      units: units ? Number(units) : null,
    };
  },

  repliesToKeyword(text) {
    return TWILIO_KEYWORDS.has(text.trim().toLowerCase());
  },
};
