// Academorix file contract:
// Purpose: Reads the community module flag per tenant and user (cached 30 s, off when config is unreachable) and provides gatedCaller() for every exposed handler.
// Boundary: what gate.service declares and nothing the rest of the access module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import { config } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { tenantCaller } from "../../../../../../lib/authz";
import { authAs } from "../../../../../../lib/synthetic-auth";

/*
 * The release gate (spec 055 CD-9): every exposed endpoint refuses while the `community` module
 * is off for the caller, whatever a client shows. The answer is read with the request's own
 * AuthData (catalogue default for the environment, then the operator's global, tenant and user
 * overrides) and kept for 30 seconds per tenant AND user: the answer is per user, so one
 * member's answer never opens the API to the rest of the academy (PR 874 review, finding 9).
 * When config can't be reached the module is treated as off.
 *
 * Work nobody asked for (subscriptions) uses `communityOnForAcademy`: the academy's own answer,
 * with no member's override.
 */

const TTL_MS = 30_000;
const cache = new Map<string, { on: boolean; at: number }>();

export const MODULE_OFF = "The community isn't switched on for this academy";

/** The cache key: one answer per tenant and user. Exported for the gate test. */
export const gateKey = (tenantId: string, userId: string) => `${tenantId}\u0000${userId}`;

async function ask(key: string, authData?: AuthData, fresh = false): Promise<boolean> {
  const hit = fresh ? undefined : cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.on;
  let on = false;
  try {
    const r = await config.moduleFlag({ key: "community" }, authData ? { authData } : undefined);
    // A fresh read is asked before deleting something: the catalogue default served while the
    // store was unreadable (`source: "defaults"`) is not an answer, so it throws like a failed read.
    if (fresh && r.source !== "store")
      throw new Error("the community flag could not be read from the store");
    on = r.on;
  } catch (e) {
    // A fresh read is asked before deleting something: a failed read must not look like "off".
    if (fresh) throw e;
    on = false;
  }
  cache.set(key, { on, at: Date.now() });
  if (cache.size > 5000) cache.delete(cache.keys().next().value!);
  return on;
}

export const EXTERNAL_UNAVAILABLE =
  "Sharing to outside social channels isn't available yet. It opens once the consent wording has been reviewed.";

/**
 * The platform flag `community.externalPublishing.available` (decision CD-22: publishing to the
 * academy's outside social channels stays off until a lawyer has read the consent wording). Off
 * everywhere by default, platform only, and off when the flag store can't be read.
 */
export async function externalPublishingAvailable(): Promise<boolean> {
  try {
    const f = await config.capabilityFlag({ key: "community.externalPublishing.available" });
    return f.on && f.source === "store";
  } catch {
    return false;
  }
}

/** Is the community on for the signed-in caller in `tenantId`? */
export async function communityOn(tenantId: string): Promise<boolean> {
  const a = getAuthData() as AuthData | null;
  if (!a || a.tenantID !== tenantId) return false;
  return ask(gateKey(tenantId, a.userID));
}

export async function requireCommunity(tenantId: string): Promise<void> {
  if (!(await communityOn(tenantId))) throw APIError.failedPrecondition(MODULE_OFF);
}

/**
 * The caller of an exposed endpoint, after the gate. Every exposed handler starts with this, so
 * nothing (input checks, rate counters, cross-service calls, the video provider) runs while the
 * module is off (PR 874 review, finding 11). `run()` checks the gate again (cached).
 */
export async function gatedCaller(): Promise<ReturnType<typeof tenantCaller>> {
  const a = tenantCaller();
  await requireCommunity(a.tenantID);
  return a;
}

/**
 * The academy's own answer (no member's override), for subscriptions and jobs. Keyed apart
 * from every member's answer. `fresh` skips the cached answer (right after the operator changed
 * the flag, when a 30-second-old "on" would be wrong) and throws when config can't be reached
 * instead of answering "off".
 */
export async function communityOnForAcademy(
  tenantId: string,
  opts: { fresh?: boolean } = {},
): Promise<boolean> {
  return ask(
    gateKey(tenantId, "academy"),
    // A fresh synthetic user: it holds no override, so the answer is the academy's own.
    authAs({ tenantID: tenantId, name: "Community" }),
    opts.fresh === true,
  );
}

/** Drop one academy's cached answers (it was just switched off): members see it at once. */
export function forgetTenant(tenantId: string): void {
  const prefix = gateKey(tenantId, "");
  for (const k of cache.keys()) if (k.startsWith(prefix)) cache.delete(k);
}

/** Tests: drop the cached answers (an operator override changes them). */
export const resetGateCache = () => cache.clear();
