import { appMeta } from "encore.dev";

import { isPreview, isProduction, isStagingFamily, type SeedEnvironment } from "./seed/policy";

/*
 * Which provider every integration talks to in this environment (provider-fakes brief §2 and
 * its safety rules; cbc6fc6270:docs/plans/provider-fakes.md). Non-secret configuration, in code, like
 * env-config.ts:
 *
 *   environment                       providers   fakes + override hooks + test-only endpoints
 *   local (`encore run`)              live        refused
 *   `encore test`                     live        allowed (tests install fakes one by one)
 *   preview (Encore "ephemeral", PR)  fake        allowed
 *   Encore "development" (dev, …)     live        refused
 *   staging                           live        refused
 *   production                        live        refused
 *
 * `fake` means: SMS, WhatsApp, email and push are recorded in the notifications `test_outbox`
 * instead of being sent; Twilio Verify issues codes it records there; Stripe, Stripe Billing, AI,
 * virus scanning, Footbar and calendar sync answer from their deterministic fakes; and every
 * provider webhook verifies against PREVIEW_SIGNING (fixed test values, not secrets), so recorded
 * callbacks can be replayed through the real signature code (apps/e2e/src/__tests__/preview).
 *
 * Safety (tested in provider-mode.test.ts): selecting `fake` anywhere fakes are refused throws.
 * The selection is evaluated when this module loads — the first service that imports it at
 * startup — so a misconfigured staging or production process stops before it serves a request.
 */

export type ProviderMode = "live" | "fake";

export type ProviderEnvKind =
  | "local"
  | "test"
  | "preview"
  | "development"
  | "staging"
  | "production";

/** The per-environment selection (config, not a secret). */
export const PROVIDER_SELECTION: Readonly<Record<ProviderEnvKind, ProviderMode>> = {
  local: "live",
  test: "live",
  preview: "fake",
  development: "live",
  staging: "live",
  production: "live",
};

/** Which row of the selection an Encore environment reads. */
export function providerEnvKind(env: SeedEnvironment): ProviderEnvKind {
  if (env.type === "test") return "test";
  if (isProduction(env)) return "production";
  if (isStagingFamily(env)) return "staging";
  if (isPreview(env)) return "preview";
  if (env.cloud === "local") return "local";
  return "development";
}

/**
 * Where fakes, the provider override hooks and the test-only endpoints may run at all: an
 * `encore test` run or a preview environment. Never local, development, staging or production.
 */
export function fakesAllowed(env: SeedEnvironment): boolean {
  return env.type === "test" || isPreview(env);
}

export class ProviderModeError extends Error {
  constructor(kind: ProviderEnvKind) {
    super(`the fake providers are selected for a ${kind} environment, where they are refused`);
    this.name = "ProviderModeError";
  }
}

/** The mode `selection` gives `env`; throws when that is `fake` where fakes are refused. */
export function selectProviderMode(
  env: SeedEnvironment,
  selection: Readonly<Record<ProviderEnvKind, ProviderMode>> = PROVIDER_SELECTION,
): ProviderMode {
  const kind = providerEnvKind(env);
  const mode = selection[kind];
  if (mode === "fake" && !fakesAllowed(env)) throw new ProviderModeError(kind);
  return mode;
}

// Evaluated at module load (service startup): a wrong selection fails the process here.
const STARTUP_MODE: ProviderMode = selectProviderMode(appMeta().environment);

/** This process's provider mode (fixed at startup). */
export const providerMode = (): ProviderMode => STARTUP_MODE;

/** Whether every integration answers from its fake here (a preview environment). */
export const fakeProviders = (): boolean => STARTUP_MODE === "fake";

/** Throws unless fakes may run here: the override hooks and test-only endpoints call it. */
export function assertFakesAllowed(what: string): void {
  if (!fakesAllowed(appMeta().environment))
    throw new Error(`${what} is for tests and preview environments only`);
}

/**
 * The signing values provider webhooks verify against when the providers are fake — FIXED TEST
 * VALUES, deliberately public: they only ever apply where `fakeProviders()` holds (a preview),
 * never where a real provider can call. apps/e2e/src/__tests__/preview/support/signing.ts holds the same
 * values to sign replayed fixtures (provider-mode.test.ts keeps the two in step).
 */
export const PREVIEW_SIGNING = {
  /** Stripe `whsec_…` for `/webhooks/stripe` and `/webhooks/stripe/connect`. */
  stripeWebhook: "whsec_preview_academorix_fixed_test_value",
  /** Meta app secret: `X-Hub-Signature-256` on `/notifications/webhooks/whatsapp`. */
  whatsappAppSecret: "preview-whatsapp-app-secret-fixed-test-value",
  /** Twilio auth token: `X-Twilio-Signature` on `/notifications/webhooks/sms/twilio/:tenant`. */
  twilioAuthToken: "preview-twilio-auth-token-fixed-test-value",
  /** Unifonic shared secret on its delivery-report callback. */
  unifonicWebhookSecret: "preview-unifonic-webhook-fixed-test-value",
  /** Svix `whsec_<base64>` for `/notifications/webhooks/resend` (base64 of a fixed phrase). */
  resendSvix: "whsec_cHJldmlldy1yZXNlbmQtc3ZpeC1maXhlZC10ZXN0LXZhbHVl",
  /** The Footbar webhook's token (`/integrations/footbar/webhook?token=…`; the path form is legacy). */
  footbarPathToken: "preview-footbar-path-token-fixed-test-value",
} as const;

/** Fake provider account ids a preview uses (never a real account). */
export const PREVIEW_ACCOUNTS = {
  twilioAccountSid: "AC-preview-fake-account",
  unifonicAppSid: "preview-unifonic-app",
  whatsappPhoneNumberId: "preview-phone-number-id",
  whatsappAccessToken: "preview-whatsapp-access-token",
  /** The assistant's own sender (ACA-2733), apart from the messaging number above. */
  whatsappAssistantPhoneNumberId: "preview-assistant-phone-number-id",
  whatsappAssistantAccessToken: "preview-whatsapp-assistant-access-token",
} as const;
