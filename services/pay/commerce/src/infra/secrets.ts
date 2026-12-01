// Secrets of this service, declared in one place. Read one only through readAppSecret (services/platform/service-kit/secrets.ts).
import { secret } from "encore.dev/config";

export const stripeSecretKey = secret("StripeSecretKey");

export const stripeWebhookSecret = secret("StripeWebhookSecret");

/** The Connect endpoint's signing secret (events on connected accounts arrive on their own endpoint). */
export const stripeConnectWebhookSecret = secret("StripeConnectWebhookSecret");

/** The platform's Connect `client_id` (`ca_…`, Stripe → Connect settings) for "I already have a Stripe account". */
export const stripeConnectClientId = secret("StripeConnectClientId");

/** Sandbox academies: Stripe TEST mode (row 20.28). */
export const stripeTestSecretKey = secret("StripeTestSecretKey");

export const stripeTestWebhookSecret = secret("StripeTestWebhookSecret");

export const stripeTestConnectWebhookSecret = secret("StripeTestConnectWebhookSecret");

export const zatcaCredentialKey = secret("ZatcaCredentialKey");

export const betterStackHeartbeatCommerceRelay = secret("BetterStackHeartbeatCommerceRelay");

export const betterStackHeartbeatReconcile = secret("BetterStackHeartbeatReconcile");
