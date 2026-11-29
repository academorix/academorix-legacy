// Academorix file contract:
// Purpose: Reads the Footbar client config and the three secrets by name (client secret, token keyring, webhook path token) and chooses the real, recorded or test-injected fetch per environment.
// Boundary: what footbar-config.service declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md
import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";
import { readAppSecret } from "../../../../../../lib/secrets";

import { envConfig, type EnvConfig } from "../../../../../../lib/env-config";
import {
  assertFakesAllowed,
  fakeProviders,
  PREVIEW_SIGNING,
} from "../../../../../../lib/provider-mode";
import { previewFootbarFetch } from "../drivers/recorded-footbar.driver";
import { keyringFrom, type Keyring } from "@academorix/backend-kit/token-crypto";

/*
 * Footbar configuration. Application secrets — names only, a human sets each value per
 * environment (`encore secret set --type <local|dev|prod> <Name>`); never in a file, test,
 * fixture, log or chat:
 *
 *   FootbarClientSecret         the OAuth client secret (Footbar shows it once)
 *   FootbarTokenEncryptionKey   keyring `<kid>:<base64 32 bytes>[,…]` — first key encrypts
 *   FootbarWebhookPathToken     the unguessable path segment of the (unsigned) webhook URL
 *
 * Config (not secret) lives in code, per environment: `footbar` in `../../lib/env-config.ts`
 * (client id, registered callback, plan tier, sandbox flag). Encore Cloud provides no arbitrary
 * process env vars, so nothing here reads `process.env`.
 *
 * Tests need none of them: local / test fall back to a development keyring and a sandbox
 * client, and the network is replaced by a recorded-fixture fetch (`setFootbarFetchForTests`).
 */

const clientSecret = secret("FootbarClientSecret");
const tokenKey = secret("FootbarTokenEncryptionKey");
const webhookPathToken = secret("FootbarWebhookPathToken");

export function isLocal(): boolean {
  const env = appMeta().environment;
  return env.cloud === "local" || env.type === "test";
}

export function isTest(): boolean {
  return appMeta().environment.type === "test";
}

export type FootbarConfig = EnvConfig["footbar"];

/** The sandbox client a preview runs (row 14.25): recorded answers, no real Footbar app. */
const PREVIEW_CLIENT_ID = "academorix-preview";

export function footbarConfig(): FootbarConfig {
  const cfg = envConfig().footbar;
  // A preview (services/lib/provider-mode.ts) runs the sandbox against the recorded Footbar.
  return fakeProviders()
    ? { ...cfg, clientId: cfg.clientId || PREVIEW_CLIENT_ID, tier: "starter", sandbox: true }
    : cfg;
}

/** Where a sandbox client secret is enough: local, test and previews. */
const sandboxSecretsAllowed = () => isLocal() || fakeProviders();

/** The client secret for the code exchange / refresh; required outside local / test / preview. */
export function footbarClientSecret(): string {
  const v = fakeProviders() ? undefined : readAppSecret(clientSecret);
  if (v) return v;
  if (sandboxSecretsAllowed()) return "local-sandbox-client-secret";
  throw new Error("FootbarClientSecret is not set for this environment");
}

/**
 * The webhook path token, or null when not configured (the endpoint then answers 404). A
 * preview uses the fixed `PREVIEW_SIGNING.footbarPathToken`, so a recorded session upload can be
 * replayed (apps/e2e/preview).
 */
export function footbarWebhookToken(): string | null {
  if (fakeProviders()) return PREVIEW_SIGNING.footbarPathToken;
  return readAppSecret(webhookPathToken) ?? null;
}

let ring: Keyring | null = null;
export function tokenKeyring(): Keyring {
  ring ??= keyringFrom({
    value: readAppSecret(tokenKey),
    allowDevKey: sandboxSecretsAllowed(),
    name: "FootbarTokenEncryptionKey",
  });
  return ring;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

let fetchOverride: FetchLike | null = null;

/** Tests only: route every Footbar call to a recorded-fixture fetch (zero network). */
export function setFootbarFetchForTests(f: FetchLike | null): void {
  if (f) assertFakesAllowed("setFootbarFetchForTests");
  fetchOverride = f;
}

/** Every Footbar call; a preview answers from the recorded Footbar (recorded-footbar.ts). */
export const footbarFetch: FetchLike = (input, init) =>
  fetchOverride
    ? fetchOverride(input, init)
    : fakeProviders()
      ? previewFootbarFetch(input, init)
      : fetch(input, init);
