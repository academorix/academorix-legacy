import { appMeta } from "encore.dev";
import { error as logError } from "encore.dev/log";

import { providerEnvKind, type ProviderEnvKind } from "./provider-mode";
import type { SeedEnvironment } from "./seed/policy";

/*
 * The one Stripe live/test guard every Stripe caller shares (SaaS billing, academies' payments,
 * Connect, webhooks). "Production" is the repo's own definition (`providerEnvKind`, which is
 * `seed/policy` `isProduction`): the environment NAMED production / prod, or a production-typed
 * environment that is not named `staging`. It is NOT Encore's `env.type === "production"` alone:
 * Encore Cloud gives a non-ephemeral cloud environment, staging included, that type.
 *
 *   key kind        production   preview / dev / staging / staging-aws / local / test
 *   live (sk_live_) accepted     refused
 *   test (sk_test_) refused      accepted
 *   other / empty   refused      refused   (an empty key is not a key: the caller treats the provider as off)
 *
 * A `sandbox` key (StripeTestSecretKey, sandbox academies) is test-only in every environment,
 * production included. Fail closed, and say nothing about the value: only `live` / `test`.
 */

export type StripeKeyKind = "live" | "test";

export type StripeKeyVerdict =
  | { ok: true; kind: StripeKeyKind }
  | {
      ok: false;
      reason: "live_outside_production" | "test_in_production" | "unrecognised";
      message: string;
    };

/** `live` or `test` from the key's prefix (never anything more), or null when it is neither. */
export function stripeKeyKind(key: string): StripeKeyKind | null {
  if (key.startsWith("sk_live_") || key.startsWith("rk_live_")) return "live";
  if (key.startsWith("sk_test_") || key.startsWith("rk_test_")) return "test";
  return null;
}

export const isProductionEnv = (env: SeedEnvironment = appMeta().environment): boolean =>
  providerEnvKind(env) === "production";

/**
 * Whether `key` may be used in `env`. `purpose` "primary" is the environment's own key
 * (StripeSecretKey); "sandbox" is the test-mode key for sandbox academies (test only, anywhere).
 * Call only with a non-empty key.
 */
export function checkStripeKey(
  key: string,
  purpose: "primary" | "sandbox" = "primary",
  env: SeedEnvironment = appMeta().environment,
): StripeKeyVerdict {
  const kind = stripeKeyKind(key);
  if (!kind)
    return {
      ok: false,
      reason: "unrecognised",
      message:
        "the Stripe key is not a recognisable secret key (check for spaces or quotes around it); it is refused",
    };
  if (purpose === "sandbox")
    return kind === "test"
      ? { ok: true, kind }
      : {
          ok: false,
          reason: "live_outside_production",
          message: "a sandbox academy takes only a Stripe test key (sk_test_ / rk_test_)",
        };
  const production = providerEnvKind(env) === "production";
  if (kind === "live" && !production)
    return {
      ok: false,
      reason: "live_outside_production",
      message: "a live Stripe key is refused outside production (test mode only)",
    };
  if (kind === "test" && production)
    return {
      ok: false,
      reason: "test_in_production",
      message: "a Stripe test key is refused in production (the live key is needed)",
    };
  return { ok: true, kind };
}

/**
 * The `livemode` rule for an incoming webhook event: `true` only in production; `false` in
 * production only when the event was signed by the sandbox (test-mode) endpoint secret. A
 * missing flag is refused in production and tolerated elsewhere (fixtures omit it; real Stripe
 * always sends it).
 */
export function checkEventLivemode(
  livemode: boolean | undefined,
  opts: { signedByTest?: boolean } = {},
  env: SeedEnvironment = appMeta().environment,
): { ok: true } | { ok: false; reason: string } {
  const kind: ProviderEnvKind = providerEnvKind(env);
  if (kind === "production") {
    if (livemode === true) return { ok: true };
    if (livemode === false && opts.signedByTest) return { ok: true };
    return {
      ok: false,
      reason:
        livemode === false
          ? "test-mode event in production"
          : "event without livemode in production",
    };
  }
  if (livemode === true) return { ok: false, reason: `live-mode event in ${kind}` };
  return { ok: true };
}

/** Logs a refused event / object: ids only, never a body, key or prefix. */
export function logLivemodeRefusal(
  what: string,
  ids: Record<string, string | undefined>,
  reason: string,
): void {
  logError(`stripe ${what} refused: ${reason}`, ids);
}

/**
 * Throws when a Stripe API response object disagrees with the key that fetched it (a `livemode`
 * that is not `keyKind === "live"`) or is live-mode outside production. Objects with no
 * `livemode` field (lists, errors) pass. `fail` builds the caller's error.
 */
export function assertResponseLivemode(
  json: unknown,
  keyKind: StripeKeyKind,
  fail: () => Error,
  env: SeedEnvironment = appMeta().environment,
): void {
  const o = json as { id?: unknown; livemode?: unknown } | null;
  if (!o || typeof o.livemode !== "boolean") return;
  const production = providerEnvKind(env) === "production";
  const mismatch = o.livemode !== (keyKind === "live") || (o.livemode && !production);
  if (!mismatch) return;
  logLivemodeRefusal(
    "response",
    { id: typeof o.id === "string" ? o.id : undefined },
    `livemode ${String(o.livemode)} does not match this environment`,
  );
  throw fail();
}
