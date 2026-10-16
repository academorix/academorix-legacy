import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";

import { envConfig, type EnvConfig } from "../../lib/env-config";
import {
  assertFakesAllowed,
  fakeProvidersSelected,
  onRestore,
  previewValue,
} from "../../lib/fakes";
import { fakeFootbar } from "./recorded-footbar";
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
  const cfg = envConfig().footbar;
  // A PR preview talks to the recorded Footbar (below), so it needs no real OAuth app.
  return fakeProvidersSelected()
    ? { ...cfg, clientId: cfg.clientId || "preview-footbar-client", sandbox: true, tier: "starter" }
    : cfg;
}

/** The client secret for the code exchange / refresh; required outside local / test. */
export function footbarClientSecret(): string {
  const v = previewValue("footbarClientSecret") ?? read(clientSecret);
  if (v) return v;
  if (isLocal()) return "local-sandbox-client-secret";
  throw new Error("FootbarClientSecret is not set for this environment");
}

/** The webhook path token, or null when not configured (the endpoint then answers 404). */
export function footbarWebhookToken(): string | null {
  return previewValue("footbarWebhookToken") ?? read(webhookPathToken) ?? null;
}

let ring: Keyring | null = null;
export function tokenKeyring(): Keyring {
  ring ??= keyringFrom({
    value: read(tokenKey),
    allowDevKey: isLocal() || fakeProvidersSelected(),
    name: "FootbarTokenEncryptionKey",
  });
  return ring;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

let fetchOverride: FetchLike | null = null;

/**
 * The test seam (docs/plans/provider-fakes.md): route every Footbar call to a recorded-fixture
 * fetch (zero network). Refuses outside `encore test` and PR previews; `null` restores.
 */
export function setFootbarFetchForTests(f: FetchLike | null): void {
  assertFakesAllowed("setFootbarFetchForTests");
  fetchOverride = f;
  if (f) onRestore(() => (fetchOverride = null));
}

/** The recorded Footbar a PR preview answers with (one per process; fake ids and tokens). */
let previewFetch: FetchLike | null = null;

export const footbarFetch: FetchLike = (input, init) => {
  if (fetchOverride) return fetchOverride(input, init);
  if (fakeProvidersSelected()) return (previewFetch ??= fakeFootbar().fetch)(input, init);
  return fetch(input, init);
};
