import { fakeProvidersSelected } from "./env";

/*
 * The fixed, public test values a PR preview uses where production holds a secret (docs/plans/
 * provider-fakes.md): webhook signing secrets, the managed SMS / WhatsApp test accounts, the
 * Footbar path token. They are NOT secrets — they sign only the fake traffic of a throw-away
 * preview, the same verification code runs as in production, and `previewValue` answers
 * `undefined` anywhere else, so a real environment can never accept a webhook signed with them.
 * No real account, number, token or key appears here; the format is `sentinel-<topic>-<hex>-never-printed`.
 */

const b64 = (s: string) => Buffer.from(s).toString("base64");

export const PREVIEW_VALUES = {
  stripeWebhook: "whsec_sentinel-preview-stripe-3f9a1c-never-printed",
  stripeConnectWebhook: "whsec_sentinel-preview-stripe-connect-8d41e2-never-printed",
  stripeBillingWebhook: "whsec_sentinel-preview-stripe-billing-52b0c7-never-printed",
  /** Svix signs with the base64 part of the `whsec_` value. */
  resendWebhook: `whsec_${b64("sentinel-preview-resend-7b2e4d-never-printed")}`,
  whatsappAccessToken: "sentinel-preview-whatsapp-token-a91c03-never-printed",
  whatsappAppSecret: "sentinel-preview-whatsapp-app-4e7d18-never-printed",
  whatsappVerifyToken: "sentinel-preview-whatsapp-verify-c2f65b-never-printed",
  whatsappPhoneNumberId: "preview-phone-number-id",
  twilioAccountSid: "AC00000000000000000000000000000000",
  twilioAuthToken: "sentinel-preview-twilio-6d03fa-never-printed",
  unifonicAppSid: "sentinel-preview-unifonic-sid-19ab7e-never-printed",
  unifonicWebhookSecret: "sentinel-preview-unifonic-hook-f40c92-never-printed",
  footbarClientSecret: "sentinel-preview-footbar-client-0b8e53-never-printed",
  footbarWebhookToken: "sentinel-preview-footbar-path-d7a914-never-printed",
} as const;

export type PreviewValueName = keyof typeof PREVIEW_VALUES;

/**
 * The fixed test value for `name` in a PR preview, `undefined` everywhere else (including
 * `encore test`, which supplies its own values through the override seams).
 */
export function previewValue(name: PreviewValueName): string | undefined {
  return fakeProvidersSelected() ? PREVIEW_VALUES[name] : undefined;
}
