import { createHmac, timingSafeEqual } from "node:crypto";

import { secret } from "encore.dev/config";
import { appMeta } from "encore.dev";

import {
  isPreview,
  isProduction,
  isStagingFamily,
  type SeedEnvironment,
} from "../../lib/seed/policy";
import { envConfig, type EnvConfig } from "../../lib/env-config";
import { readAppSecret } from "../../lib/secrets";

/*
 * The Ops claim (ACA-2141, ADR 0056 decision 4: the ops host is a realm). The Ops Worker (apps/operator/worker) verifies
 * the Cloudflare Access token and forwards `X-Academorix-Ops-Claim`: `v1.<base64url JSON {v,email,host,iat,exp}>.<base64url
 * HMAC-SHA256 of "v1.<payload>">`, signed with a secret only the Worker and this service hold. Operator authority
 * (AuthData.operator) is granted only to a request carrying a valid claim whose email is the session user's own: a
 * roster member's console session, a request that skipped the Worker, or a forged header is never an Ops session.
 *
 * `OpsClaimSecret` holds one secret, or two separated by a comma while one is rotated (either verifies). Where the claim
 * is required (staging, production, any environment this file does not know) and the secret is missing, nobody is an
 * operator: it fails closed. Locally, in tests, in the Encore development environment and in PR previews it is not
 * required: no Ops Worker stands in front there, and the preview's own operator account reads the recorded inbox.
 */

const opsClaimSecret = secret("OpsClaimSecret");

/**
 * Every environment's Ops host. A local run and `encore test` accept any of them (no Ops Worker stands in front there, and
 * the tests mint claims for each); a deployed environment accepts only its own (`opsClaimHostsFor`).
 */
export const OPS_HOSTS = [
  "ops.academorix.com",
  "staging.ops.academorix.com",
  "ops.academorix.online",
] as const;

/**
 * The Ops hosts a claim may name in an environment (the host the Worker saw), ACA-2766: exactly that environment's own
 * Ops host, so a claim minted for staging's Ops never passes on production and the reverse, even if a secret were ever
 * shared. An environment with no Ops host accepts none. Pure.
 */
export function opsClaimHostsFor(c: Pick<EnvConfig, "name" | "opsUrl">): readonly string[] {
  if (c.name === "local" || c.name === "test") return OPS_HOSTS;
  if (!c.opsUrl) return [];
  try {
    return [new URL(c.opsUrl).hostname.toLowerCase()];
  } catch {
    return [];
  }
}

const MAX_LENGTH = 1024;
const SKEW_SECONDS = 5;

export type ClaimVerdict =
  | { ok: true; email: string; host: string }
  | { ok: false; reason: string };

const b64urlToString = (s: string): string => Buffer.from(s, "base64url").toString("utf8");

/** Verify a claim header (pure: the secrets, the session user's email and the clock are passed in). */
export function verifyOpsClaim(
  header: string | null | undefined,
  secrets: readonly string[],
  expectedEmail: string | null,
  nowMs: number = Date.now(),
  hosts: readonly string[] = opsClaimHostsFor(envConfig()),
): ClaimVerdict {
  const keys = secrets.map((s) => s.trim()).filter(Boolean);
  if (!keys.length) return { ok: false, reason: "no secret" };
  if (!header || header.length > MAX_LENGTH) return { ok: false, reason: "no claim" };
  const parts = header.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return { ok: false, reason: "malformed" };
  const [v, payload, sig] = parts as [string, string, string];
  const given = Buffer.from(sig, "base64url");
  const signed = keys.some((k) => {
    const want = createHmac("sha256", k).update(`${v}.${payload}`).digest();
    return given.length === want.length && timingSafeEqual(given, want);
  });
  if (!signed) return { ok: false, reason: "bad signature" };
  let claim: { v?: unknown; email?: unknown; host?: unknown; iat?: unknown; exp?: unknown };
  try {
    claim = JSON.parse(b64urlToString(payload));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (claim.v !== 1 || typeof claim.email !== "string" || typeof claim.host !== "string")
    return { ok: false, reason: "malformed" };
  if (typeof claim.iat !== "number" || typeof claim.exp !== "number")
    return { ok: false, reason: "malformed" };
  const now = Math.floor(nowMs / 1000);
  if (claim.exp < now) return { ok: false, reason: "expired" };
  if (claim.iat - SKEW_SECONDS > now) return { ok: false, reason: "not yet valid" };
  if (!hosts.includes(claim.host.toLowerCase())) return { ok: false, reason: "wrong host" };
  if (!expectedEmail || claim.email.trim().toLowerCase() !== expectedEmail.trim().toLowerCase())
    return { ok: false, reason: "wrong person" };
  return { ok: true, email: claim.email.trim().toLowerCase(), host: claim.host.toLowerCase() };
}

/** The configured secrets (one, or two while rotating); empty when unset. */
export function configuredOpsClaimSecrets(): string[] {
  return (readAppSecret(opsClaimSecret) ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

let testDeps: { required: boolean; secrets: readonly string[] } | null = null;
/** Test seam (like `operatorSessionPolicyForTest`): pretend the claim is required, with these secrets; null restores. */
export function opsClaimForTest(
  deps: { required: boolean; secrets: readonly string[] } | null,
): void {
  testDeps = deps;
}

/**
 * Whether operator authority needs a valid claim in this environment. Not required only where no Ops Worker can stand
 * in front: a local run or test, the Encore development environment, and a PR preview (type ephemeral, cloud not
 * local). Everything else, staging and production and any environment we do not recognise, requires it (fails closed).
 */
export function opsClaimRequiredIn(env: SeedEnvironment): boolean {
  if (env.cloud === "local" || env.type === "test") return false;
  // A staging or production environment is never exempt, whatever type Encore gives it.
  if (isStagingFamily(env) || isProduction(env)) return true;
  return !(env.type === "development" || isPreview(env));
}

export const opsClaimRequired = (): boolean => opsClaimRequiredIn(appMeta().environment);

/**
 * Does this request's claim allow operator authority for the session's user? Not required (local, tests): yes.
 * Required: only with a valid claim for this user. The reason is for logs and tests, never a response.
 */
export function opsAccessGranted(
  header: string | null | undefined,
  sessionEmail: string | null,
  nowMs: number = Date.now(),
  deps: { required: boolean; secrets: readonly string[] } = testDeps ?? {
    required: opsClaimRequired(),
    secrets: configuredOpsClaimSecrets(),
  },
): ClaimVerdict | { ok: true; email: null; host: null } {
  if (!deps.required) return { ok: true, email: null, host: null };
  return verifyOpsClaim(header, deps.secrets, sessionEmail, nowMs);
}
