import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";

import { envConfig, type EnvConfig } from "../../lib/env-config";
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

export type FootbarConfig = EnvConfig["footbar"];

export function footbarConfig(): FootbarConfig {
  return envConfig().footbar;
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
