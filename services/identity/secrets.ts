import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";

/*
 * Application secrets — names only. A human sets each value per environment:
 *   encore secret set --type <local|dev|prod> BetterAuthSecret
 * Never in a file, test, fixture, log or chat. Tests run with none of them set.
 */
const betterAuthSecret = secret("BetterAuthSecret");
const googleClientSecret = secret("GoogleClientSecret");
const appleClientSecret = secret("AppleClientSecret");
const microsoftClientSecret = secret("MicrosoftClientSecret");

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
