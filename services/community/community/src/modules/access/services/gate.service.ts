import { APIError } from "encore.dev/api";
import { config } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { gateKey as moduleGateKey, makeModuleGate } from "#lib/module-gate";

/*
 * The release gate (spec 055 CD-9): every exposed endpoint refuses while the `community` module
 * is off for the caller, whatever a client shows. The answer is read with the request's own
 * AuthData (catalogue default for the environment, then the operator's global, tenant and user
 * overrides) and kept for 30 seconds per tenant AND user: the answer is per user, so one
 * member's answer never opens the API to the rest of the academy (PR 874 review, finding 9).
 *
 * The answer comes from the shared gate (makeModuleGate, ../../lib/module-gate.ts, CTO ruling
 * 30 Nov, 22d round 4), never a copy of it: `community` is an optional module, so a stored OFF
 * refuses, and so does a global kill switch stored OFF. While config can't answer from its store
 * (it served the catalogue only, or the call threw) the gate refuses while the kill switch is last
 * known engaged or not known on this instance, else answers the last value the store gave for the
 * academy; with nothing known for the academy it refuses (`whenUnknown: "closed"`, a child-contact
 * surface: CTO ruling 30 Nov, 22d round 4 fix), never the catalogue default. Each such decision
 * logs one `module_flag_unreadable` line.
 *
 * Work nobody asked for (subscriptions) uses `communityOnForAcademy`: the academy's own answer,
 * with no member's override. Before deleting something (the switch-off purge, a new facts copy)
 * it is asked `fresh`: config's store itself, which throws while the store can't answer, so a
 * fallback answer never purges or copies anything.
 */

/** This gate answers `community` only, so the read names the key (packages/academorix/cli/src/core/scripts/check/module-gates.script.mjs). */
const gate = makeModuleGate((_kind, _key, authData) =>
  config.moduleFlag({ key: "community" }, authData ? { authData } : undefined),
);

export const MODULE_OFF = "The community isn't switched on for this academy";

/** The cache key: one answer per tenant and user. Exported for the gate test. */
export const gateKey = (tenantId: string, userId: string) =>
  moduleGateKey(tenantId, userId, "community");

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
  return gate.moduleOn("community", tenantId);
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
 * the flag, when a 30-second-old "on" would be wrong) and reads config's store itself: it throws
 * when the store can't answer instead of answering a last-known or default value.
 */
export async function communityOnForAcademy(
  tenantId: string,
  opts: { fresh?: boolean } = {},
): Promise<boolean> {
  return gate.moduleOnForAcademy("community", tenantId, { fresh: opts.fresh === true });
}

/** Drop one academy's cached answers (it was just switched off): members see it at once. */
export function forgetTenant(tenantId: string): void {
  gate.forgetTenant(tenantId);
}

/** Tests: drop the cached and the last-known answers (an operator override changes them). */
export const resetGateCache = () => gate.reset();
