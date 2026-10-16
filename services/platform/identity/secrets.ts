import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";
import { keyringFrom, type Keyring } from "@academorix/backend-kit/token-crypto";

/*
 * Application secrets — names only. A human sets each value per environment:
 *   encore secret set --type <local|dev|prod> BetterAuthSecret
 * Never in a file, test, fixture, log or chat. Tests run with none of them set.
 */
const betterAuthSecret = secret("BetterAuthSecret");
const googleClientSecret = secret("GoogleClientSecret");
const appleClientSecret = secret("AppleClientSecret");
const microsoftClientSecret = secret("MicrosoftClientSecret");
/*
 * UAE PASS (backlog 16.3, ADR 0012). Client id + secret come from the UAE PASS onboarding team
 * per environment (staging credentials for local / staging, production ones for production).
 * The Emirates ID number (`idn`) is sealed with `UaePassIdnEncryptionKey` (keyring
 * `<kid>:<base64 32 bytes>[,…]`, first key encrypts) and deduplicated by an HMAC keyed with
 * `UaePassIdnHashKey` (any long random string; never rotated without re-hashing every row).
 */
const uaePassClientId = secret("UaePassClientId");
const uaePassClientSecret = secret("UaePassClientSecret");
const uaePassIdnEncryptionKey = secret("UaePassIdnEncryptionKey");
const uaePassIdnHashKeySecret = secret("UaePassIdnHashKey");
/** Better Auth Infrastructure (dashboard) project key. Empty = the dashboard plugin is off. */
const betterAuthApiKey = secret("BetterAuthApiKey");
/**
 * Twilio Verify (backlog 13.3): phone sign-in / verification OTPs. The account credentials are the
 * same secrets notifications declares (Encore secrets are app-wide by name); the Verify service
 * SID is new. Any of the three empty = phone sign-in is off.
 */
const twilioAccountSid = secret("TwilioAccountSid");
const twilioAuthToken = secret("TwilioAuthToken");
const twilioVerifyServiceSid = secret("TwilioVerifyServiceSid");
/**
 * The shared password of the demo-world accounts (identity/demo-accounts.ts), used only where
 * the seed policy allows demo data (local, development, staging). Production holds a throw-away
 * value only so Encore deploys; nothing reads it there. Never logged, returned or stored in a file.
 */
const demoAccountPasswordSecret = secret("DemoAccountPassword");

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

/**
 * The signing secret. Required outside local / test; locally Better Auth falls back to its own
 * development default (and warns), so `encore run` and `encore test` need no secret.
 */
export function authSecret(): string | undefined {
  const v = read(betterAuthSecret);
  if (!v && !isLocal()) throw new Error("BetterAuthSecret is not set for this environment");
  return v;
}

/** Social provider secrets are optional: a provider is enabled only when its secret is set. */
export function socialSecrets() {
  return {
    google: read(googleClientSecret),
    apple: read(appleClientSecret),
    microsoft: read(microsoftClientSecret),
  };
}

/**
 * The Better Auth dashboard key (owner decision 2026-10-03: dashboard on). Optional: when it is
 * empty the `dash()` plugin is not mounted, so local / test and any environment without a key
 * send nothing to Better Auth Infrastructure.
 */
export function dashApiKey(): string | undefined {
  return read(betterAuthApiKey);
}

/** The demo accounts' password, or undefined when unset / shorter than the 12-character minimum. */
export function demoAccountPassword(): string | undefined {
  const v = read(demoAccountPasswordSecret);
  return v && v.length >= 12 && v.length <= 128 ? v : undefined;
}

/** Twilio Verify credentials, or undefined when any of the three secrets is unset. */
export function twilioVerify():
  | { accountSid: string; authToken: string; serviceSid: string }
  | undefined {
  const accountSid = read(twilioAccountSid);
  const authToken = read(twilioAuthToken);
  const serviceSid = read(twilioVerifyServiceSid);
  return accountSid && authToken && serviceSid ? { accountSid, authToken, serviceSid } : undefined;
}

/** UAE PASS credentials (backlog 16.3); a human sets both per environment. Unset = provider off. */
export function uaePassCredentials(): { clientId?: string; clientSecret?: string } {
  return { clientId: read(uaePassClientId), clientSecret: read(uaePassClientSecret) };
}

let idnRing: Keyring | null = null;
/**
 * The keyring sealing Emirates ID numbers. Local / test fall back to the obviously non-secret
 * development key; anywhere else an unset `UaePassIdnEncryptionKey` refuses to seal (the sign-in
 * is then refused rather than storing the number in the clear).
 */
export function uaePassIdnKeyring(): Keyring {
  idnRing ??= keyringFrom({
    value: read(uaePassIdnEncryptionKey),
    allowDevKey: isLocal(),
    name: "UaePassIdnEncryptionKey",
  });
  return idnRing;
}

/** The HMAC key for the Emirates ID duplicate check; a fixed development value locally only. */
export function uaePassIdnHashKey(): string {
  const v = read(uaePassIdnHashKeySecret);
  if (v) return v;
  if (isLocal()) return "academorix-local-dev-idn-hash-key-not-a-secret";
  throw new Error("UaePassIdnHashKey is not set for this environment");
}
