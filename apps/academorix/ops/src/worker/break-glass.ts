// Ops > Maintenance, break-glass (ACA-2928 w2c, CTO ruling 30 Nov; replaces the w2a group check). When the API cannot be
// reached, the normal path (roster `support`, a fresh second factor, a reason, the API's yes) is not
// available. Then, and only to turn maintenance ON, a person may use break-glass: a DEDICATED path,
// `BREAK_GLASS_PATH`, that is its own Cloudflare Access application with an email allow policy (the owner
// and the named operators; the list is kept in Cloudflare, never in this repository).
//
//   - The Worker verifies `Cf-Access-Jwt-Assertion` against the team's certs
//     (`https://academorix.cloudflareaccess.com/cdn-cgi/access/certs`, cached, `kid` honoured) and checks
//     the issuer, expiry, issued-at and that `aud` is THAT application's AUD tag. The Ops application's
//     token does not open it, and its token does not open the rest of Ops.
//   - The AUD is configuration, not a secret: `BREAK_GLASS_ACCESS_AUD` in wrangler.jsonc `vars`. Empty
//     or unset = break-glass is OFF (503 "not configured"). A missing or bad token = 403.
//   - The Access identity providers of the Academorix account (One-time PIN, Cloudflare account login)
//     send no groups, so there is no group check and no call to the Access identity endpoint: the
//     application's email allow policy is the only list.
//
// The end time (required, at most 8 hours away) and OFF needing the API are checked in
// worker/maintenance.ts (`handleBreakGlass`). Docs: apps/academorix/docs/src/internal/runbooks/incident.md section 5,
// apps/academorix/docs/src/internal/runbooks/ops-access.md step 7.

import { type AccessDecision, ACCESS_HEADER, verifyAccessToken } from "./access.ts";

/** The dedicated path. Its own Access application covers it (and only it is routed here: exact match). */
export const BREAK_GLASS_PATH = "/ops-maintenance/break-glass";

/** The Academorix Cloudflare account's Access team (the brief's certs URL); not a secret. */
export const BREAK_GLASS_TEAM = "academorix.cloudflareaccess.com";

/** How long the API health probe may take before the API counts as away. */
export const HEALTH_TIMEOUT_MS = 5_000;

/** The Worker's configuration for break-glass (wrangler.jsonc `vars`). */
export interface BreakGlassEnv {
  /** The AUD tag of the break-glass Access application. Empty or unset = break-glass off. */
  BREAK_GLASS_ACCESS_AUD?: string;
}

/** Who the break-glass application let in. */
export interface BreakGlassIdentity {
  email: string;
}

/** The answer of the break-glass token check: an identity, or a refusal with its stable code. */
export type BreakGlassDecision =
  | { ok: true; identity: BreakGlassIdentity }
  | { ok: false; status: 403 | 503; code: string };

/** The configured AUD, or null when break-glass is off. */
export function breakGlassAud(env: BreakGlassEnv): string | null {
  const aud = (env.BREAK_GLASS_ACCESS_AUD ?? "").trim();
  return aud || null;
}

/**
 * Check this request's Access token for the break-glass application. Pure but for the key fetch (`f`)
 * and the clock (`nowMs`). Never falls back to the Ops application's AUD.
 */
export async function checkBreakGlass(
  req: Request,
  env: BreakGlassEnv,
  f: typeof fetch = fetch,
  nowMs: number = Date.now(),
): Promise<BreakGlassDecision> {
  const aud = breakGlassAud(env);
  if (!aud) return { ok: false, status: 503, code: "maintenance_break_glass_not_configured" };
  const d: AccessDecision = await verifyAccessToken(
    req.headers.get(ACCESS_HEADER),
    { team: BREAK_GLASS_TEAM, aud, requireIat: true },
    f,
    nowMs,
  );
  if (!d.ok)
    return d.status === 503
      ? { ok: false, status: 503, code: "maintenance_break_glass_access_unavailable" }
      : { ok: false, status: 403, code: "maintenance_break_glass_access_refused" };
  const email = (d.email ?? "").trim();
  if (!email) return { ok: false, status: 403, code: "maintenance_break_glass_access_refused" };
  return { ok: true, identity: { email } };
}

/**
 * Is the API healthy now? `GET <API_ORIGIN>/health` with a short timeout: a 2xx is healthy; no answer,
 * a timeout or any other status is not (break-glass is for the API being away).
 */
export async function apiHealthy(apiOrigin: string, f: typeof fetch = fetch): Promise<boolean> {
  try {
    const res = await f(new URL("/health", apiOrigin).toString(), {
      method: "GET",
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    });
    await res.body?.cancel().catch(() => undefined);
    return res.ok;
  } catch {
    return false;
  }
}
