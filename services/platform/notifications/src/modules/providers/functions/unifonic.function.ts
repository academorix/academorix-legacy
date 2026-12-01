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
} from "../services/sms.service";

/*
 * Unifonic SMS (REST, `el.cloud.unifonic.com`). Credentials: `appSid` (the application's
 * secret id) and `webhookSecret` (a random value the academy also configures on the delivery
 * report callback). The sender is a registered alphanumeric Sender ID (UAE TDRA / KSA CST
 * require pre-registration) or a number.
 *
 * Delivery reports are authenticated either by `Authorization: Bearer <webhookSecret>` (a
 * custom header on the callback) or by `X-Unifonic-Signature` = hex HMAC-SHA256(webhookSecret,
 * raw body). Anything else is refused with 401.
 */

const API = "https://el.cloud.unifonic.com/rest";

function need(c: SmsCredentials) {
  if (!c.appSid) throw new ProviderError("AUTH", "unifonic:missing_credentials");
}

interface UnifonicBody {
  success?: boolean | string;
  errorCode?: string;
  message?: string;
  data?: { MessageID?: string | number; NumberOfUnits?: string | number };
  simulated?: boolean;
}

function codeOf(status: number, b: UnifonicBody): ProviderError {
  const pc = `unifonic:${b.errorCode ?? `http_${status}`}`;
  if (status === 401 || status === 403 || b.errorCode === "ER-01")
    return new ProviderError("AUTH", pc);
  if (status === 429) return new ProviderError("RATE_LIMIT", pc);
  if (b.errorCode === "ER-03" || b.errorCode === "ER-10")
    return new ProviderError("SENDER_INVALID", pc);
  if (b.errorCode === "ER-04" || b.errorCode === "ER-08")
    return new ProviderError("RECIPIENT_INVALID", pc);
  return new ProviderError("UNKNOWN", pc);
}

const ok = (b: UnifonicBody) => b.success === true || b.success === "true";

const STATUS: Record<string, SmsDeliveryStatus> = {
  sent: "sent",
  delivered: "delivered",
  undeliverable: "failed",
  undelivered: "failed",
  failed: "failed",
  rejected: "failed",
  expired: "failed",
};

/** Unifonic's body signature (exported for tests). */
export const unifonicSignature = (secret: string, rawBody: string) =>
  createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");

function fields(raw: string): Record<string, string> {
  const t = raw.trim();
  if (t.startsWith("{")) {
    try {
      return Object.fromEntries(
        Object.entries(JSON.parse(t) as Record<string, unknown>).map(([k, v]) => [
          k.toLowerCase(),
          v == null ? "" : String(v),
        ]),
      );
    } catch {
      return {};
    }
  }
  return Object.fromEntries([...new URLSearchParams(t)].map(([k, v]) => [k.toLowerCase(), v]));
}

export const unifonic: SmsProvider = {
  id: "unifonic",
  credentialFields: [
    { name: "appSid", label: "AppSid", secret: true },
    { name: "webhookSecret", label: "Delivery report secret", secret: true },
  ],

  validateSender(from) {
    return isE164(from) || /^[A-Za-z0-9 .-]{1,11}$/.test(from);
  },

  async verifyCredentials(creds) {
    need(creds);
    const r = await providerFetch(`${API}/Account/GetBalance`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ AppSid: creds.appSid!, responseType: "JSON" }).toString(),
    });
    const b = (await r.json().catch(() => ({}))) as UnifonicBody;
    if (r.ok && (ok(b) || b.simulated)) return;
    throw codeOf(r.status, b);
  },

  async send(input, creds) {
    need(creds);
    const form = new URLSearchParams({
      AppSid: creds.appSid!,
      SenderID: input.from,
      Recipient: input.to.replace(/^\+/, ""),
      Body: input.body,
      responseType: "JSON",
      CorrelationID: input.idempotencyKey.slice(0, 64),
    });
    if (input.statusCallbackUrl) form.set("statusCallback", input.statusCallbackUrl);
    const r = await providerFetch(`${API}/SMS/messages`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    const b = (await r.json().catch(() => ({}))) as UnifonicBody;
    if (r.ok && b.simulated)
      return { providerMessageId: `ufn_sim_${input.idempotencyKey.slice(-12)}`, units: 1 };
    if (r.ok && ok(b) && b.data?.MessageID != null)
      return {
        providerMessageId: String(b.data.MessageID),
        units: Math.max(1, Number(b.data.NumberOfUnits ?? 1)),
      };
    throw codeOf(r.status, b);
  },

  verifyWebhook(req: WebhookRequest, creds) {
    const secret = creds.webhookSecret;
    if (!secret) return false;
    const auth = header(req.headers, "authorization");
    if (auth?.startsWith("Bearer ")) return safeEqual(auth.slice(7), secret);
    const sig = header(req.headers, "x-unifonic-signature");
    return !!sig && safeEqual(sig.toLowerCase(), unifonicSignature(secret, req.rawBody));
  },

  parseWebhook(req): ParsedWebhook {
    const f = fields(req.rawBody);
    const status = (f.status ?? f.messagestatus ?? "").toLowerCase();
    const id = f.messageid ?? f.message_id;
    if (id && STATUS[status])
      return {
        kind: "status",
        providerMessageId: id,
        status: STATUS[status],
        units: f.numberofunits ? Number(f.numberofunits) : null,
      };
    const from = f.from ?? f.sender ?? f.recipient;
    const text = f.body ?? f.message ?? f.text;
    if (from && text !== undefined)
      return { kind: "inbound", from: from.startsWith("+") ? from : `+${from}`, text };
    return null;
  },

  repliesToKeyword() {
    return false;
  },
};
