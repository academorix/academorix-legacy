import { currentRequest } from "encore.dev";

import { verifyCfAccessJwt, type CfAccessVerifyOptions } from "./cf-access";
import { cfAccessConfig, type CfAccessConfig, type CfAccessEnvKey } from "./env-config";
import {
  isPreview,
  isProduction,
  isStaging,
  isStagingFamily,
  type SeedEnvironment,
} from "./seed/policy";

/*
 * The guard for TEST-ENVIRONMENT developer endpoints (owner, 26 Nov: the Dev tools drawer on dev,
 * staging and every preview): the seed account list (`GET /dev/demo-accounts`) and the seed-only
 * sign-in (`POST /auth/dev/seed-sign-in`). The stricter `localDevOnly`
 * (`@academorix/backend-kit/dev-only`) still guards every other `/dev/` endpoint (a passwordless
 * session for any address, the open seeds, codes read back): those stay local-only.
 *
 * Two checks, both server-side, in this order:
 *
 *   1. The environment, from Encore's own `appMeta().environment` (never a request header):
 *        local     `encore run` / `encore test` on this machine
 *        dev       an Encore cloud environment of type development outside the staging family
 *        preview   an Encore preview (ephemeral) environment
 *        staging   exactly `staging-aws` (the seed policy's allow-list; AWS only, ACA-3083)
 *      Production (by name or type, `isProduction`) and anything else: refused.
 *   2. Outside a local run, a valid Cloudflare Access token (`Cf-Access-Jwt-Assertion`) for that
 *      environment's Access applications (`cfAccess.*` in env-config.ts). Unset config refuses.
 *
 * A refusal is null; the endpoint answers `not_found`, as if the path didn't exist (never 403).
 * The ACA-2189 repo check (platform/service-kit/__tests__/dev-endpoints-local-only.test.ts) requires every `/dev/` endpoint
 * to call this or a local-only guard first.
 */

export type TestEnvKind = "local" | CfAccessEnvKey;

/** Which test environment `env` is, or null (production and anything unknown). */
export function testEnvKind(env: SeedEnvironment): TestEnvKind | null {
  if (isProduction(env)) return null;
  if (env.cloud === "local")
    return env.type === "development" || env.type === "test" ? "local" : null;
  if (isStaging(env)) return "staging";
  if (isStagingFamily(env)) return null; // plain `staging`, `staging-eu` … never
  if (isPreview(env)) return "preview";
  if (env.type === "development") return "dev";
  return null;
}

/** Whether `env` is a test environment at all (the environment half of `testEnvOnly`). */
export function testEnvAllowed(env: SeedEnvironment): boolean {
  return testEnvKind(env) !== null;
}

/** Who passed the guard: the environment, and the Access identity (null on a local run). */
export interface TestEnvAccess {
  kind: TestEnvKind;
  /** The Access email (or a service token's client id); null on a local run. */
  accessIdentity: string | null;
}

export interface TestEnvDeps extends CfAccessVerifyOptions {
  /** Tests: the Access settings instead of `cfAccess.*` for the environment. */
  config?: CfAccessConfig;
}

/** The guard: who may use a test-environment endpoint here, or null (answer `not_found`). */
export async function testEnvOnly(
  env: SeedEnvironment,
  accessJwt: string | null | undefined,
  deps: TestEnvDeps = {},
): Promise<TestEnvAccess | null> {
  const kind = testEnvKind(env);
  if (!kind) return null;
  if (kind === "local") return { kind, accessIdentity: null };
  const identity = await verifyCfAccessJwt(accessJwt, deps.config ?? cfAccessConfig(kind), deps);
  if (!identity) return null;
  return { kind, accessIdentity: identity.email ?? identity.commonName };
}

/** The header Cloudflare Access adds to every request it lets through to the origin. */
export const CF_ACCESS_JWT_HEADER = "cf-access-jwt-assertion";

/** The Access token on the current Encore API call (a header, never a body field), or null. */
export function requestAccessJwt(): string | null {
  const req = currentRequest();
  if (!req || req.type !== "api-call") return null;
  const v = req.headers[CF_ACCESS_JWT_HEADER];
  return (Array.isArray(v) ? v[0] : v) ?? null;
}
