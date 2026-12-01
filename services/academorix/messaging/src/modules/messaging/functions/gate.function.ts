/**
 * messaging's module gate (`messages`): the shared gate's answer for a member and for the academy,
 * and the academy's answer with its reason for the inbound path (ACA-2889 follow-up).
 */
import { config } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { coded } from "#lib/errors";
import type { ModuleVerdict } from "#lib/flag-answer";
import { gateKey as moduleGateKey, makeModuleGate } from "#lib/module-gate";

/*
 * The module gate (owner decision D2, ACA-2011, 21 Nov 2026, which switched two-way messaging off
 * for the Oryx pilot; on again by default since the owner's "all on now", 28 Nov 2026, FIG-88,
 * and an operator can still switch it off per academy). Every exposed endpoint (and the stream) refuses
 * with `failed_precondition` and the stable code `messaging_module_off` while the `messages`
 * module is off for the caller, whatever a client shows. The answer is read with the request's own
 * AuthData (catalogue default for the environment, then the operator's global, tenant and user
 * overrides) and kept for 30 seconds per tenant AND user, so one member's override never opens the
 * API to the rest of the academy.
 *
 * The answer comes from the shared gate (makeModuleGate, ../../lib/module-gate.ts, CTO ruling
 * 30 Nov, 22d round 4), never a copy of it: `messages` is an optional module, so a stored OFF
 * refuses, and so does a global kill switch stored OFF. While config can't answer from its store
 * (it served the catalogue only, or the call threw) the gate refuses while the kill switch is last
 * known engaged or not known on this instance, else answers the last value the store gave for the
 * academy; with nothing known for the academy it refuses (`whenUnknown: "closed"`, a child-contact
 * surface: CTO ruling 30 Nov, 22d round 4 fix), never the catalogue default. Each such decision
 * logs one `module_flag_unreadable` line.
 *
 * Only exposed endpoints and the inbound WhatsApp subscription are gated. An inbound reply that
 * meets a closed gate is never dropped: it is held (shown to nobody) and replayed into its thread
 * once `messagingOnForAcademy` answers open again (ACA-2889, whatsapp-inbound.ts). Everything internal
 * stays ungated on purpose, so privacy rights and retention keep working while the module is
 * off: erasure, member erasure, account export, the retention purgeDaily, threadAccess,
 * unreadCountsInternal, the reports engagement feed, the demo purge and coverage, fanout, unfurl
 * and the settings cache.
 *
 * Work nobody asked for (subscriptions, the held-reply replay sweep) uses `messagingOnForAcademy`:
 * the academy's own answer, with no member's override. The inbound reply path reads the same answer
 * with its reason (`messagingVerdictForAcademy`), so it can tell the academy's own stored OFF
 * ("academy_off": a family who writes then gets one automatic reply a day) from an outage, an
 * unknown state or the kill switch (nobody is answered; ACA-2889 follow-up, inbound-replay.ts).
 */

/** This gate answers `messages` only, so the read names the key (packages/academorix/cli/src/core/scripts/check/module-gates.script.mjs). */
const gate = makeModuleGate((_kind, _key, authData) =>
  config.moduleFlag({ key: "messages" }, authData ? { authData } : undefined),
);

/** The refusal's words, for a person who can act on them. */
export const MODULE_OFF = "Messaging isn't switched on for this academy";

/** The refusal's stable code (never renamed). */
export const MESSAGING_MODULE_OFF_CODE = "messaging_module_off";

/** The cache key: one answer per tenant and user. Exported for the gate test. */
export const gateKey = (tenantId: string, userId: string) =>
  moduleGateKey(tenantId, userId, "messages");

/** Is messaging on for the signed-in caller in `tenantId`? */
export async function messagingOn(tenantId: string): Promise<boolean> {
  return gate.moduleOn("messages", tenantId);
}

/** Refuses (`failed_precondition`, `messaging_module_off`) unless messaging is on for the caller. */
export async function requireMessaging(tenantId: string): Promise<void> {
  if (!(await messagingOn(tenantId)))
    throw coded.failedPrecondition(MESSAGING_MODULE_OFF_CODE, MODULE_OFF);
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
  return gate.moduleOnForAcademy("messages", tenantId);
}

/**
 * The academy's own answer with its reason (the same cached answer as `messagingOnForAcademy`):
 * "academy_off" only for a stored OFF the store answered for the academy itself.
 */
export async function messagingVerdictForAcademy(tenantId: string): Promise<ModuleVerdict> {
  return gate.academyVerdict("messages", tenantId);
}

/** Tests: drop the cached and the last-known answers (an operator override changes them). */
export const resetGateCache = () => gate.reset();
