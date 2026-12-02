import { createHmac } from "node:crypto";

/*
 * Signs replayed provider callbacks the way each provider does, with the fixed values a preview's
 * webhooks verify against (row 14.25). These MUST equal PREVIEW_SIGNING in
 * services/platform/service-kit/provider-mode.ts — services/platform/service-kit/__tests__/provider-mode.test.ts reads this file and fails
 * when they drift. They are public test values, honoured only where the fake providers run (a
 * preview environment), never by staging or production.
 */
export const PREVIEW_SIGNING = {
  stripeWebhook: "whsec_preview_academorix_fixed_test_value",
  whatsappAppSecret: "preview-whatsapp-app-secret-fixed-test-value",
  twilioAuthToken: "preview-twilio-auth-token-fixed-test-value",
  unifonicWebhookSecret: "preview-unifonic-webhook-fixed-test-value",
  resendSvix: "whsec_cHJldmlldy1yZXNlbmQtc3ZpeC1maXhlZC10ZXN0LXZhbHVl",
  footbarPathToken: "preview-footbar-path-token-fixed-test-value",
} as const;

/** `Stripe-Signature: t=…,v1=…` — HMAC-SHA256 over `${t}.${body}`. */
export function stripeSignature(
  body: string,
  secret: string = PREVIEW_SIGNING.stripeWebhook,
  at = new Date(),
): string {
  const t = Math.floor(at.getTime() / 1000);
  const v1 = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  return `t=${t},v1=${v1}`;
}

/** Meta's `X-Hub-Signature-256: sha256=<hex HMAC-SHA256 of the raw body>`. */
export function whatsappSignature(
  body: string,
  appSecret: string = PREVIEW_SIGNING.whatsappAppSecret,
): string {
  return `sha256=${createHmac("sha256", appSecret).update(body).digest("hex")}`;
}

/**
 * Twilio's `X-Twilio-Signature`: base64 HMAC-SHA1 of the full URL followed by every form
 * parameter, sorted by name, as name + value.
 */
export function twilioSignature(
  url: string,
  form: URLSearchParams,
  authToken: string = PREVIEW_SIGNING.twilioAuthToken,
): string {
  const keys = [...new Set(form.keys())].sort();
  const data =
    url +
    keys
      .map((k) =>
        form
          .getAll(k)
          .map((v) => k + v)
          .join(""),
      )
      .join("");
  return createHmac("sha1", authToken).update(data, "utf8").digest("base64");
}

/** Svix headers (Resend): `svix-id`, `svix-timestamp`, `svix-signature: v1,<base64>`. */
export function svixHeaders(
  body: string,
  id: string,
  secret: string = PREVIEW_SIGNING.resendSvix,
  at = new Date(),
): Record<string, string> {
  const ts = String(Math.floor(at.getTime() / 1000));
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const sig = createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest("base64");
  return { "svix-id": id, "svix-timestamp": ts, "svix-signature": `v1,${sig}` };
}
