import type { ProviderTier } from "@academorix/domain";
import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";

import { keyringFrom, type Keyring } from "../lib/token-crypto";

/*
 * Footbar configuration. Application secrets — names only, a human sets each value per
 * environment (`encore secret set --type <local|dev|prod> <Name>`); never in a file, test,
 * fixture, log or chat:
 *
 *   FootbarClientSecret         the OAuth client secret (Footbar shows it once)
 *   FootbarTokenEncryptionKey   keyring `<kid>:<base64 32 bytes>[,…]` — first key encrypts
 *   FootbarWebhookPathToken     the unguessable path segment of the (unsigned) webhook URL
 *
 * Config (not secret), from the environment:
 *   FOOTBAR_CLIENT_ID      the app's client id
 *   FOOTBAR_REDIRECT_URI   the registered https callback, exact (trailing slash included)
 *   FOOTBAR_TIER           discovery | starter | traction (default starter — the launch plan)
 *   FOOTBAR_BASE_URL       override for a sandbox (default https://api.footbar.com)
 *
 * Tests need none of them: local / test fall back to a development keyring and a sandbox
 * client, and the network is replaced by a recorded-fixture fetch (`setFootbarFetchForTests`).
 */

const clientSecret = secret("FootbarClientSecret");
const tokenKey = secret("FootbarTokenEncryptionKey");
const webhookPathToken = secret("FootbarWebhookPathToken");

function read(s: () => string): string | undefined {
  try {
    const v = s();
    return v ? v : undefined;
  } catch {
    return undefined;
  }
}

export function isLocal(): boolean {
  const env = appMeta().environment;
  return env.cloud === "local" || env.type === "test";
}

export function isTest(): boolean {
  return appMeta().environment.type === "test";
}

export interface FootbarConfig {
  clientId: string;
  redirectUri: string;
  baseUrl: string | undefined;
  tier: ProviderTier;
  /** Neither a client id nor a secret: the flow runs against the sandbox / recorded responses. */
  sandbox: boolean;
}

export function footbarConfig(): FootbarConfig {
  const env = process.env;
  const tier = (env.FOOTBAR_TIER ?? "starter") as ProviderTier;
  const clientId = env.FOOTBAR_CLIENT_ID ?? (isLocal() ? "academorix-local" : "");
  return {
    clientId,
    redirectUri:
      env.FOOTBAR_REDIRECT_URI ??
      (isLocal() ? "http://127.0.0.1:4000/integrations/footbar/callback" : ""),
    baseUrl: env.FOOTBAR_BASE_URL,
    tier: ["discovery", "starter", "traction"].includes(tier) ? tier : "starter",
    sandbox: !env.FOOTBAR_CLIENT_ID && isLocal(),
  };
}

/** The client secret for the code exchange / refresh; required outside local / test. */
export function footbarClientSecret(): string {
  const v = read(clientSecret);
  if (v) return v;
  if (isLocal()) return "local-sandbox-client-secret";
  throw new Error("FootbarClientSecret is not set for this environment");
}

/** The webhook path token, or null when not configured (the endpoint then answers 404). */
export function footbarWebhookToken(): string | null {
  return read(webhookPathToken) ?? null;
}

let ring: Keyring | null = null;
export function tokenKeyring(): Keyring {
  ring ??= keyringFrom({
    value: read(tokenKey),
    allowDevKey: isLocal(),
    name: "FootbarTokenEncryptionKey",
  });
  return ring;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

let fetchOverride: FetchLike | null = null;

/** Tests only: route every Footbar call to a recorded-fixture fetch (zero network). */
export function setFootbarFetchForTests(f: FetchLike | null): void {
  if (!isTest()) throw new Error("setFootbarFetchForTests is for tests only");
  fetchOverride = f;
}

export const footbarFetch: FetchLike = (input, init) =>
  fetchOverride ? fetchOverride(input, init) : fetch(input, init);
