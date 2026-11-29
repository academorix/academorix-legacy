import { getAuthData } from "~encore/auth";
import { config } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { tenantCaller } from "../../../../../../lib/authz";
import { coded } from "../../../../../../lib/errors";
import { authAs } from "../../../../../../lib/synthetic-auth";

/*
 * The module gate (owner decision D2, ACA-2011, 21 Nov 2026, which switched two-way messaging off
 * for the Oryx pilot; on again by default since the owner's "all on now", 28 Nov 2026, FIG-88,
 * and an operator can still switch it off per academy). Every exposed endpoint (and the stream) refuses
 * with `failed_precondition` while the `messages` module is off for the caller, whatever a
 * client shows. The answer is read with the request's own AuthData (catalogue default for the
 * environment, then the operator's global, tenant and user overrides) and kept for 30 seconds per
 * tenant AND user, so one member's override never opens the API to the rest of the academy.
 * When config can't be reached the module is treated as off (fail closed).
 *
 * Only exposed endpoints and the inbound WhatsApp subscription are gated. Everything internal
 * stays ungated on purpose, so privacy rights and retention keep working while the module is
 * off: erasure, member erasure, account export, the retention purgeDaily, threadAccess,
 * unreadCountsInternal, the reports engagement feed, the demo purge and coverage, fanout, unfurl
 * and the settings cache.
 *
 * Work nobody asked for (subscriptions) uses `messagingOnForAcademy`: the academy's own answer,
 * with no member's override.
 */

const TTL_MS = 30_000;
const cache = new Map<string, { on: boolean; at: number }>();

export const MODULE_OFF = "Messaging isn't switched on for this academy";

/** The cache key: one answer per tenant and user. Exported for the gate test. */
export const gateKey = (tenantId: string, userId: string) => `${tenantId}\u0000${userId}`;

async function ask(key: string, authData?: AuthData): Promise<boolean> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.on;
  let on = false;
  try {
    const r = await config.moduleFlag({ key: "messages" }, authData ? { authData } : undefined);
    on = r.on;
  } catch {
    on = false;
  }
  cache.set(key, { on, at: Date.now() });
  if (cache.size > 5000) cache.delete(cache.keys().next().value!);
  return on;
}

/** Is messaging on for the signed-in caller in `tenantId`? */
export async function messagingOn(tenantId: string): Promise<boolean> {
  const a = getAuthData() as AuthData | null;
  if (!a || a.tenantID !== tenantId) return false;
  return ask(gateKey(tenantId, a.userID));
}

export async function requireMessaging(tenantId: string): Promise<void> {
  if (!(await messagingOn(tenantId)))
    throw coded.failedPrecondition("messaging_module_off", MODULE_OFF);
}

/**
 * The caller of an exposed endpoint, after the gate. Every exposed handler starts with this, so
 * nothing (input checks, rate counters, cross-service calls) runs while the module is off.
 */
export async function gatedCaller(): Promise<ReturnType<typeof tenantCaller>> {
  const a = tenantCaller();
  await requireMessaging(a.tenantID);
  return a;
}

/**
 * The academy's own answer (no member's override), for subscriptions and jobs. Keyed apart from
 * every member's answer.
 */
export async function messagingOnForAcademy(tenantId: string): Promise<boolean> {
  return ask(
    gateKey(tenantId, "academy"),
    // A fresh synthetic user: it holds no override, so the answer is the academy's own.
    authAs({ tenantID: tenantId, name: "Messaging" }),
  );
}

/** Tests: drop the cached answers (an operator override changes them). */
export const resetGateCache = () => cache.clear();
