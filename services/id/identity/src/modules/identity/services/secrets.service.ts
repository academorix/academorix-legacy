import { appMeta } from "encore.dev";
import { readAppSecret } from "#lib/secrets";
import type { AppleSignInKey } from "../functions/apple-client-secret.function";
import {
  appleClientSecret,
  appleSignInKeyId,
  appleSignInPrivateKey,
  appleTeamId,
  betterAuthApiKey,
  betterAuthSecret,
  demoAccountPassword as demoAccountPasswordSecret,
  googleClientSecret,
  microsoftClientSecret,
  turnstileSecretKey,
  twilioAccountSid,
  twilioAuthToken,
  twilioVerifyServiceSid,
  uaePassClientId,
  uaePassClientSecret,
} from "../../../infra/secrets";

/** The Turnstile secret key, or undefined when unset (and always under `encore test`). */
export function turnstileSecret(): string | undefined {
  return readAppSecret(turnstileSecretKey);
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
  const v = readAppSecret(betterAuthSecret);
  if (!v && !isLocal()) throw new Error("BetterAuthSecret is not set for this environment");
  return v;
}

/** Social provider secrets are optional: a provider is enabled only when its secret is set. */
export function socialSecrets() {
  return {
    google: readAppSecret(googleClientSecret),
    apple: readAppSecret(appleClientSecret),
    microsoft: readAppSecret(microsoftClientSecret),
  };
}

/** The Sign in with Apple key, or undefined when any of its three secrets is unset. */
export function appleSignInKey(): AppleSignInKey | undefined {
  const privateKey = readAppSecret(appleSignInPrivateKey);
  const keyId = readAppSecret(appleSignInKeyId);
  const teamId = readAppSecret(appleTeamId);
  return privateKey && keyId && teamId ? { privateKey, keyId, teamId } : undefined;
}

/**
 * The Better Auth dashboard key (owner decision 2026-10-03: dashboard on). Optional: when it is
 * empty the `dash()` plugin is not mounted, so local / test and any environment without a key
 * send nothing to Better Auth Infrastructure.
 */
export function dashApiKey(): string | undefined {
  return readAppSecret(betterAuthApiKey);
}

/** The demo accounts' password, or undefined when unset / shorter than the 12-character minimum. */
export function demoAccountPassword(): string | undefined {
  const v = readAppSecret(demoAccountPasswordSecret);
  return v && v.length >= 12 && v.length <= 128 ? v : undefined;
}

/** Twilio Verify credentials, or undefined when any of the three secrets is unset. */
export function twilioVerify():
  | { accountSid: string; authToken: string; serviceSid: string }
  | undefined {
  const accountSid = readAppSecret(twilioAccountSid);
  const authToken = readAppSecret(twilioAuthToken);
  const serviceSid = readAppSecret(twilioVerifyServiceSid);
  return accountSid && authToken && serviceSid ? { accountSid, authToken, serviceSid } : undefined;
}

/** UAE PASS credentials (backlog 16.3); a human sets both per environment. Unset = provider off. */
export function uaePassCredentials(): { clientId?: string; clientSecret?: string } {
  return {
    clientId: readAppSecret(uaePassClientId),
    clientSecret: readAppSecret(uaePassClientSecret),
  };
}
